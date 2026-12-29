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
          const started = (logs: string) => logs.includes('nitro.start') && logs.includes('admin.created') && logs.includes('Listening on:')
          if (started(await docker('logs', app))) return true
          if (await docker('inspect', '-f', '{{.State.Running}}', app) === 'false') {
            // 自動SIGTERMでは、最初のログ取得と状態取得の間に正常終了する場合がある。
            const logs = await docker('logs', app)
            assert(termOnAdminLog && started(logs) && /^SIGTERM \d+ 0/m.test(logs), 'Nitro の起動中に停止')
            return true
          }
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
      let unconfirmed = 0
      if (scenario.enabled) {
        const final = [...appLogs.matchAll(/\{"event":"otlp.buffer.final"[^}]*\}/g)]
        assert.equal(final.length, 1, 'shutdownとcloseで終了集計を重複させない')
        const stats = JSON.parse(final[0][0])
        assert.equal(stats.records, 0)
        assert.equal(stats.bytes, 0)
        assert.equal(stats.exporterSucceeded + stats.failures + stats.stopped, 3)
        assert(requests.length > 0, '終了までに起動ログの送信を試行する')
        assert.equal(requests.reduce((sum, row) => sum + Number(row[3]), 0), 1, '起動ログの再送なし')
        assert(requests.every(row => row[4] === '0'), 'nitro.closeは標準出力だけに記録する')
        // 起動ログの複数バッチへの分割は、起動処理と10msの送信間隔に依存する。
        const submitted = requests.reduce((sum, row) => sum + Number(row[2]), 0)
        assert.equal(stats.exporterSucceeded, scenario.ack ? 3 : 0)
        unconfirmed = scenario.ack ? 0 : submitted
        if (scenario.requestBeforeTerm) assert(Number(requests[0][1]) <= signalTime)
        assert.equal(responses.length, scenario.ack || label === 'G' ? requests.length : 0)
        assert(flushMs !== null && flushMs <= 1500, 'flush の終了予算（観測許容500ms込み）')
        assert.match(appLogs, /^request \d+ [1-9]\d*/m, 'Exporter Worker のHTTP要求を観測')
        if (scenario.mode === 'timeout') {
          assert.equal(stats.shutdownTimedOut, true)
          assert.match(appLogs, /^resources \d+ [1-9]\d* .*TCP/m, '無応答中のWorkerのソケットを観測')
          assert.match(rxLogs, /response.close \d+ finished false/)
        }
        if (label === 'G') {
          // Retry-Afterの3秒はExporterの1.5秒予算を超えるため、503のバッチは破棄される。
          assert(stats.failures > 0)
          assert(submitted <= 3, '503で同じレコードを再送しない')
        }
      } else {
        assert.equal(flushMs, null)
        assert.equal(requests.length, 0)
        assert.equal(responses.length, 0)
      }
      assert(nodeMs <= 1500 && dockerMs <= 1500, 'Nodeとコンテナの終了予算（観測許容500ms込み）')
      c.diagnostic(JSON.stringify({
        label, nodeMs, dockerMs, flushMs, http: requests.length, unconfirmed,
        status: state.Status, code: state.ExitCode, oomKilled: state.OOMKilled, finishedAt: state.FinishedAt,
      }))
    })
  }
})
