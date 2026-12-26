import { fork } from 'node:child_process'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const dev = process.argv[2] === 'dev'
const reload = dev && process.argv.includes('--reload')
const receiver = reload ? createServer((req, res) => {
  req.resume()
  console.log('batch', Date.now())
  res.end()
}).listen(14318, '127.0.0.1') : undefined
const port = dev ? '19461' : '19462'
const origin = 'http://127.0.0.1:' + port
const secret = () => randomBytes(32).toString('hex')
const child = fork(dev ? 'node_modules/nitro/dist/cli/index.mjs' : '.output/server/index.mjs',
  dev ? ['dev', '--port', port, '--host', '127.0.0.1'] : [], {
    cwd: new URL('../../apps/server/', import.meta.url), silent: true, timeout: reload ? 120000 : 25000,
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('OTEL_'))),
      HOST: '127.0.0.1', PORT: port, DATABASE_URL: 'file:' + join(tmpdir(), secret() + '.sqlite'),
      ADMIN_USERNAME: 'tester', ADMIN_PASSWORD: secret(), TURNSTILE_ENABLED: 'false',
      BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: secret(), VENUE_ENCRYPTION_KEY: secret(),
      OTEL_LOGS_EXPORTER: 'otlp', OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:14318',
      OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: 'http://127.0.0.1:14318/v1/logs',
      OTEL_EXPORTER_OTLP_HEADERS: '', OTEL_EXPORTER_OTLP_LOGS_HEADERS: '',
    },
  })
child.stdout?.pipe(process.stdout)
child.stderr?.pipe(process.stderr)
try {
  for (let n = 0; n < 60; n++) {
    await wait(250)
    const res = await fetch(origin + '/api/health', { signal: AbortSignal.timeout(1000) }).catch(() => null)
    if (res?.ok) {
      console.log('health', res.status)
      if (reload) {
        // 再構築中の応答待ちが重なっても子プロセスの期限を超えないようにする。
        const until = Date.now() + 80000
        while (Date.now() < until) {
          await wait(2000)
          const health = await fetch(origin + '/api/health', { signal: AbortSignal.timeout(3000) }).catch(() => null)
          console.log('reload health', health?.status ?? 'unavailable')
        }
        if (!(await fetch(origin + '/api/health', { signal: AbortSignal.timeout(5000) })).ok) throw new Error('reload failed')
      } else await wait(6000)
      break
    }
    if (child.exitCode !== null || n === 59) throw new Error('health failed')
  }
} finally {
  child.kill()
  receiver?.close()
}
