import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { test } from 'node:test'
import { promisify } from 'node:util'

const invoke = promisify(execFile)
async function docker(...args: string[]) {
  const { stdout, stderr } = await invoke('docker', args, { timeout: 35_000, maxBuffer: 12 * 1024 ** 2 })
  return args[0] === 'logs' ? stdout + stderr : stdout.trim()
}

const image = 'cplt:bounded-load'
const mount = ['--mount', `type=bind,source=${import.meta.dirname},target=/poc,readonly`]
const reliability = [
  { mode: '200', large: false },
  { mode: 'timeout', large: false },
  { mode: 'retry', large: false },
  { mode: '200', large: true },
  { mode: 'timeout', large: true },
  { mode: 'retry', large: true },
  { mode: 'worker-exit', large: true },
  { mode: '401', large: false },
  { mode: 'unavailable', large: false },
]
const performanceCases = [
  ...[1000, 5000, 12000].flatMap(rate => [32, 128, 256].map(batch => ({ rate, batch, mode: 'pace' }))),
  { rate: 5000, batch: 0, mode: 'stdout' },
].map(entry => ({ ...entry, large: false }))
const outcomes: { mode: string, large: boolean, rate?: number, batch?: number }[] =
  process.env.POC_RUN === 'performance' ? performanceCases : reliability

test('Nitro の有限キューと公式 OTLP Exporter', async t => {
  const network = 'cplt-bounded-' + randomBytes(5).toString('hex')
  await docker('network', 'create', '--internal', network)
  t.after(() => docker('network', 'rm', network))

  for (const [index, { mode, large, rate, batch }] of outcomes.entries()) {
    await t.test(rate ? `${mode} ${rate}/s batch=${batch}` : `${mode} ${large ? '16 KiB' : '256 B'}`, async c => {
      const app = `${network}-app-${index}`
      const receiver = `${network}-receiver-${index}`
      c.after(async () => {
        await Promise.allSettled([docker('rm', '-f', app), docker('rm', '-f', receiver)])
      })
      await docker('run', '-d', '--name', receiver, '--network', network, '--network-alias', 'receiver',
        ...mount, 'node:24-bookworm-slim', 'node', '/poc/receiver.mts', mode === 'worker-exit' || mode === 'unavailable' ? '200' : mode, 'load')
      const preload = mode === 'worker-exit' ? ' --import=/poc/worker-failure.mjs' : ''
      await docker('run', '-d', '--name', app, '--network', network, ...mount,
        '--log-driver', 'local', '--log-opt', 'max-size=2m', '--log-opt', 'max-file=2',
        '-e', `NODE_OPTIONS=--require=/poc/resources.mjs${preload}`,
        '-e', 'ADMIN_USERNAME=tester',
        '-e', `ADMIN_PASSWORD=${randomBytes(24).toString('hex')}`,
        '-e', 'BETTER_AUTH_URL=http://127.0.0.1:3000',
        '-e', `BETTER_AUTH_SECRET=${randomBytes(32).toString('hex')}`,
        '-e', `VENUE_ENCRYPTION_KEY=${randomBytes(32).toString('hex')}`,
        '-e', 'CPLT_OTLP_BUFFER=bounded', '-e', `OTEL_LOGS_EXPORTER=${mode === 'stdout' ? 'none' : 'otlp'}`,
        ...(batch ? ['-e', `CPLT_OTLP_BATCH_SIZE=${batch}`] : []),
        '-e', `OTEL_EXPORTER_OTLP_ENDPOINT=http://${mode === 'unavailable' ? 'missing-receiver' : 'receiver'}:4318`, image)

      const health = () => docker('exec', '-e', 'NODE_OPTIONS=', app, 'node', '-e',
        "fetch('http://127.0.0.1:3000/api/health',{signal:AbortSignal.timeout(3000)}).then(r=>console.log(r.status))")
      const deadline = performance.now() + 12_000
      while (await health().catch(() => '') !== '200') {
        assert(performance.now() < deadline, 'Nitro の起動タイムアウト')
        await wait(50)
      }
      // 起動時の送信成功・失敗または Worker 停止を先に確定させる。
      await wait(1800)
      let running = true
      const probes: string[] = []
      const load = docker('exec', '-e', 'NODE_OPTIONS=', app, 'node', '-e', `fetch('http://127.0.0.1:3000/api/otel-poc-load?large=${Number(large)}&rate=${rate ?? 0}').then(async r=>{if(!r.ok)throw Error(r.status);console.log(await r.text())})`)
        .finally(() => { running = false })
      const monitoring = async () => {
        do {
          probes.push(await health().catch(() => 'error'))
          await wait(100)
        } while (running)
      }
      const [loadResult] = await Promise.all([load, monitoring()])
      assert(probes.length > 0 && probes.every(status => status === '200'), '高負荷中のヘルス確認')
      assert.equal(await health(), '200')
      assert.equal(await docker('exec', '-e', 'NODE_OPTIONS=', app, 'node', '-e', `
        const socket = new WebSocket('ws://127.0.0.1:3000/ws/public', {
          headers: { origin: 'http://127.0.0.1:3000' },
        })
        const timer = setTimeout(() => { socket.close(); process.exitCode = 1 }, 3000)
        socket.onopen = () => { clearTimeout(timer); console.log('open'); socket.close() }
        socket.onerror = () => { clearTimeout(timer); process.exitCode = 1 }
      `), 'open')
      await docker('kill', '--signal=TERM', app)
      assert.equal(await docker('wait', app), '0')
      const output = await docker('logs', '--tail', '45', app)
      assert.match(output, /"event":"nitro.close"/, '終了中もPinoの標準出力を継続する')
      const term = Number(output.match(/^SIGTERM (\d+) 0/m)?.[1])
      const exit = Number(output.match(/^exit (\d+) 0/m)?.[1])
      assert(exit - term <= 1500, 'SIGTERM からの実終了が予算を超えた')
      const statsLine = output.match(/\{"event":"otlp.buffer.final"[^\n]+/)?.[0]
      const stats = statsLine ? JSON.parse(statsLine) : undefined
      if (mode !== 'stdout') {
        assert(stats)
        assert(stats.peakRecords <= stats.maxRecords && stats.peakBytes <= stats.maxBytes)
        assert.equal(stats.records, 0)
        assert.equal(stats.bytes, 0)
        assert.equal(stats.workerExits, mode === 'worker-exit' ? 1 : 0)
        if (mode === '401' || mode === 'unavailable') {
          assert(stats.failures > 0)
          assert.equal(stats.exporterSucceeded, 0)
        }
      }
      const rx = await docker('logs', receiver)
      const received = [...rx.matchAll(/^load (\d+)$/gm)].reduce((sum, row) => sum + Number(row[1]), 0)
      if (mode === '200' || mode === 'pace') assert(received > 0)
      if (mode === 'worker-exit' || mode === 'unavailable') assert.equal(received, 0)
      c.diagnostic(JSON.stringify({ mode, rate, batch, ...JSON.parse(loadResult), probes: probes.length, shutdownMs: exit - term, stats, received }))
    })
  }
})
