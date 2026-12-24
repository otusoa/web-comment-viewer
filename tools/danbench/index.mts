import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { withServer } from './server.mts'
import { report } from './report.mts'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { users: { type: 'string' }, duration: { type: 'string' }, 'reconnect-batch': { type: 'string' },
    delivery: { type: 'string', default: 'presenter' }, help: { type: 'boolean' } },
})
if (positionals[0] === 'server') positionals.shift()
const scenario = positionals.shift() ?? 'smoke'
const defaults = new Map([['smoke', '30s'], ['normal', '10m'], ['burst', '60s'], ['soak', '3h'],
  ['entry', '1s'], ['rate-limit', '1s'], ['reconnect', '30s'], ['stress', '2m']])
const users = Number(values.users ?? (scenario === 'smoke' ? 5 : scenario === 'stress' ? 1000 : 100))
const duration = values.duration ?? defaults.get(scenario) ?? ''
const reconnectBatch = Number(values['reconnect-batch'] ?? Math.min(users, 100))
const match = /^(\d+)(s|m|h)$/.exec(duration)
const ms = match ? Number(match[1]) * ({ s: 1000, m: 60000, h: 3600000 }[match[2]] ?? 0) : 0
if (values.help || positionals.length || !defaults.has(scenario) || !Number.isInteger(users)
  || !['all', 'presenter'].includes(values.delivery)
  || (values['reconnect-batch'] !== undefined && scenario !== 'reconnect')
  || !Number.isInteger(reconnectBatch) || reconnectBatch < 1 || reconnectBatch > users
  || users < 1 || users > 1000 || ms < 1000 || ms > 86400000) {
  console.log('pnpm danbench [server] [' + [...defaults.keys()].join('|') + '] [--users 1..1000] [--duration 60s|10m|3h] [--reconnect-batch 1..users] [--delivery all|presenter]')
  process.exit(values.help ? 0 : 1)
}

const local = 'tools/danbench/.bin/k6-v2.4.0-windows-amd64/k6.exe'
const executable = process.env.K6_BIN || (existsSync(local) ? local : 'k6')
await withServer(async (origin, password, samples) => {
  async function admin(path: string, body: object, cookie = '') {
    const response = await fetch(origin + '/api/' + path, {
      method: path === 'admin/venue' ? 'PATCH' : 'POST', headers: { origin, cookie, 'content-type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) throw Error(path + ' HTTP ' + response.status)
    await response.text()
    return response.headers.getSetCookie().find(c => c.startsWith('better-auth.session_token='))?.split(';')[0]
  }
  const prepared = await fetch(origin + '/api/operator/prepare', { method: 'POST', headers: { origin } })
  const ticket = prepared.headers.getSetCookie().find(c => c.startsWith('cp_lt_login='))?.split(';')[0]
  if (!ticket) throw Error('管理者ログインの準備に失敗しました')
  const cookie = await admin('auth/sign-in/username', { username: 'tester', password }, ticket)
  if (!cookie) throw Error('管理者ログイン失敗')
  await admin('admin/venue', { revision: 0, isOpen: true, pinEnabled: false }, cookie)

  const time = new Date().toISOString()
  const path = 'tools/danbench/reports/' + time.replaceAll(':', '-') + '-' + scenario
  mkdirSync('tools/danbench/reports', { recursive: true })
  samples.length = 0
  const child = spawn(executable, ['run', '--quiet', '--no-usage-report', '--address', '',
    '--summary-export', path + '.k6.json', 'tools/danbench/scenario.ts'], {
    windowsHide: true, stdio: 'inherit',
    env: {
      ...process.env, ORIGIN: origin, USERS: String(users), MS: String(ms), CASE: scenario, RECONNECT_BATCH: String(reconnectBatch),
      DELIVERY: values.delivery,
      K6_WEB_DASHBOARD: 'true', K6_WEB_DASHBOARD_PORT: '-1',
      K6_WEB_DASHBOARD_PERIOD: ms >= 600000 ? '5s' : ms < 5000 ? '200ms' : '1s',
      K6_WEB_DASHBOARD_EXPORT: path + '.k6.html',
    },
  })
  const stop = () => child.kill()
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  let code
  try {
    ;[code] = await once(child, 'exit')
  } catch (cause) {
    throw Error('k6 をインストールするか K6_BIN を指定してください', { cause })
  } finally {
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
  }
  if (!existsSync(path + '.k6.json')) throw Error('k6 が集計前に終了しました')
  const { metrics } = JSON.parse(readFileSync(path + '.k6.json', 'utf8'))
  const totals: Record<string, number> = {}
  const latency: Record<string, Record<string, number> | null> = {}
  for (const key of Object.keys(metrics)) {
    if (key.startsWith('dan_') && metrics[key].med === undefined) totals[key.slice(4)] = metrics[key].count
  }
  for (const name of ['http_req_duration', 'dan_post', 'dan_delivery', 'dan_presenter', 'dan_connection']) {
    const m = metrics[name]
    latency[name] = m ? { count: m.count, p50: m.med, p95: m['p(95)'], p99: m['p(99)'], max: m.max } : null
  }
  const ok = code === 0 && samples.length > 0 && totals.completed === 1 && totals.received === totals.expected
  const reasons = ['k6 終了コード ' + code]
  if (!metrics.dan_entry?.count) reasons.push('初回入場・接続が未完了')
  else if (scenario === 'reconnect' && !totals.completed) reasons.push('再接続試験が中断')
  if (metrics.http_req_failed?.value) reasons.push('HTTP失敗 ' + metrics.http_req_failed.passes + '/' + metrics.http_req_duration.count)
  if (!samples.length) reasons.push('CPU・メモリの標本なし')
  for (const key of Object.keys(metrics)) {
    const m = metrics[key]
    if (key.startsWith('dan_') && Object.values(m.thresholds ?? {}).includes(true)) reasons.push(key + '=' + m.count)
  }
  report({ scenario, users, duration, delivery: values.delivery, reconnectBatch: scenario === 'reconnect' ? reconnectBatch : undefined,
    entryMs: metrics.dan_entry?.max ?? 0, activeMs: metrics.dan_active?.max ?? 0,
    ok, failure: ok ? '' : reasons.join(' / '), totals, samples, latency }, time, path)
  if (!ok) process.exitCode = 1
})
