import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { test } from 'node:test'
import { promisify } from 'node:util'

const scenarios = {
  A: { mode: '200', enabled: false, requestBeforeTerm: false, ack: false },
  B: { mode: '200', enabled: true, requestBeforeTerm: false, ack: true },
  C: { mode: 'delay', enabled: true, requestBeforeTerm: false, ack: true },
  D: { mode: 'timeout', enabled: true, requestBeforeTerm: false, ack: false },
  E: { mode: 'timeout', enabled: true, requestBeforeTerm: true, ack: false },
  F: { mode: '200', enabled: true, requestBeforeTerm: true, ack: true },
  G: { mode: 'retry', enabled: true, requestBeforeTerm: true, ack: false },
}
const image = process.env.POC_IMAGE ?? 'cplt:p75-worker'
const root = import.meta.dirname
const mount = ['--mount', `type=bind,source=${root},target=/poc,readonly`]
const call = promisify(execFile)
const docker = async (...args: string[]) => {
  try {
    const { stdout, stderr } = await call('docker', args, { timeout: 15000 })
    return (args[0] === 'logs' ? stdout + stderr : stdout).trim()
  } catch {
    throw new Error(`Docker の処理に失敗しました (${args[0]})`)
  }
}

async function waitFor(check: () => Promise<boolean>, description: string) {
  const deadline = performance.now() + 10000
  do {
    if (await check()) return
    await wait(50)
  } while (performance.now() < deadline)
  throw new Error(`期限超過: ${description}`)
}

test('Docker OTLP shutdown', async t => {
  const network = 'cplt-otel-' + randomBytes(4).toString('hex')
  const adminPassword = randomBytes(24).toString('hex')
  const authSecret = randomBytes(32).toString('hex')
  const venueKey = randomBytes(32).toString('hex')
  await docker('network', 'create', '--internal', network)
  t.after(() => docker('network', 'rm', network))

  for (const [label, scenario] of Object.entries(scenarios)) {
    await t.test(label, async c => {
      const termOnAdminLog = scenario.enabled && !scenario.requestBeforeTerm
      const app = `${network}-app-${label}`
      const rx = `${network}-rx-${label}`
      c.after(async () => { await Promise.allSettled([docker('rm', '-f', app), docker('rm', '-f', rx)]) })
      await docker('run', '-d', '--name', rx, '--network', network, '--network-alias', 'receiver',
        ...mount, 'node:24-bookworm-slim', 'node', '/poc/receiver.mts', scenario.mode)
      try {
        await docker('run', '-d', '--name', app, '--network', network, ...mount,
          '-e', 'NODE_OPTIONS=--require=/poc/resources.mjs', '-e', 'LOG_LEVEL=debug',
          '-e', `POC_TERM_ON_ADMIN_LOG=${Number(termOnAdminLog)}`,
          '-e', `OTEL_LOGS_EXPORTER=${scenario.enabled ? 'otlp' : 'none'}`,
          '-e', 'OTEL_EXPORTER_OTLP_ENDPOINT=http://receiver:4318', '-e', 'OTEL_EXPORTER_OTLP_TIMEOUT=5000',
          '-e', 'ADMIN_USERNAME=tester', '-e', `ADMIN_PASSWORD=${adminPassword}`,
          '-e', 'BETTER_AUTH_URL=http://127.0.0.1:3000', '-e', `BETTER_AUTH_SECRET=${authSecret}`,
          '-e', `VENUE_ENCRYPTION_KEY=${venueKey}`, image)
        await waitFor(async () => {
          const logs = await docker('logs', app)
          if (logs.includes('nitro.start') && logs.includes('admin.created') && logs.includes('Listening on:')) return true
          assert.equal(await docker('inspect', '-f', '{{.State.Running}}', app), 'true', 'Nitro の起動中に停止')
          return false
        }, 'Nitro 起動')
        if (scenario.requestBeforeTerm) {
          const marker = label === 'E' ? /^received /m : /^response.close \d+ finished true$/m
          await waitFor(async () => marker.test(await docker('logs', rx)), '終了前のOTLP送信')
        }
        if (!termOnAdminLog) await docker('kill', '--signal=TERM', app)
        await waitFor(async () => (await docker('inspect', '-f', '{{.State.Status}}', app)) === 'exited', 'Node.js 終了')
      } finally {
        const logs = await Promise.allSettled([docker('logs', app), docker('logs', rx)])
        for (const entry of logs) if (entry.status === 'fulfilled') c.diagnostic(entry.value)
      }
      const state = JSON.parse(await docker('inspect', '-f', '{{json .State}}', app))
      const appLogs = await docker('logs', app)
      const rxLogs = await docker('logs', rx)
      assert.equal(state.Status, 'exited')
      assert.equal(state.ExitCode, 0)
      assert.equal(state.OOMKilled, false)
      const signal = appLogs.match(/^SIGTERM (\d+) 0/m)
      const exit = appLogs.match(/^exit (\d+) 0[ \t]*(.*)$/m)
      assert(signal && exit, 'SIGTERM受信とNodeの終了イベント')
      assert.match(appLogs, /^beforeExit \d+ 0/m)
      assert(!/TCP|Timeout|MessagePort/.test(exit[2]), '終了時のメインスレッドに通信・タイマーが残っていない')
      assert.match(appLogs, /"event":"nitro.close"/)
      const signalTime = Number(signal[1])
      const nodeMs = Number(exit[1]) - signalTime
      const dockerMs = Date.parse(state.FinishedAt) - signalTime
      const flush = appLogs.match(/"event":"otlp.shutdown.complete","durationMs":(\d+)/)
      const flushMs = flush ? Number(flush[1]) : null
      const requests = [...rxLogs.matchAll(/^received (\d+) records (\d+) start (\d+) close (\d+)$/gm)]
      const responses = [...rxLogs.matchAll(/^response.close \d+ finished true$/gm)]
      assert.equal(requests.length, Number(scenario.enabled))
      assert.equal(responses.length, Number(scenario.ack || label === 'G'))
      let unconfirmed = 0
      if (scenario.enabled) {
        const [, timestamp, records, startupLogs, closeLogs] = requests[0]
        assert.deepEqual([records, startupLogs, closeLogs], ['3', '1', '0'])
        unconfirmed = scenario.ack ? 0 : Number(records)
        assert.equal(Number(timestamp) < signalTime, scenario.requestBeforeTerm)
        assert(flushMs !== null && flushMs <= 1500, 'flush の終了予算（観測許容500ms込み）')
        assert.match(appLogs, /^request \d+ [1-9]\d*/m, 'Exporter Worker のHTTP要求を観測')
        if (scenario.mode === 'timeout') {
          assert.match(appLogs, /^resources \d+ [1-9]\d* .*TCP/m, '無応答中のWorkerのソケットを観測')
          assert.match(rxLogs, /response.close \d+ finished false/)
        }
        if (label === 'G') {
          const workerSamples = [...appLogs.matchAll(/^resources (\d+) [1-9]\d* (.*)$/gm)]
          assert(workerSamples.some(([, time, resources]) => Number(time) >= signalTime && /Timeout/.test(resources)),
            '503応答後のWorkerの再試行タイマーを観測')
        }
      } else {
        assert.equal(flushMs, null)
      }
      assert(nodeMs <= 1500 && dockerMs <= 1500, 'Nodeとコンテナの終了予算（観測許容500ms込み）')
      c.diagnostic(JSON.stringify({
        label, nodeMs, dockerMs, flushMs, http: requests.length, unconfirmed,
        status: state.Status, code: state.ExitCode, oomKilled: state.OOMKilled, finishedAt: state.FinishedAt,
      }))
    })
  }
})
