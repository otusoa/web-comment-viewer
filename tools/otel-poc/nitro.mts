import { fork } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const dev = process.argv[2] === 'dev'
const port = dev ? '19461' : '19462'
const origin = 'http://127.0.0.1:' + port
const secret = () => randomBytes(32).toString('hex')
const child = fork(dev ? 'node_modules/nitro/dist/cli/index.mjs' : '.output/server/index.mjs',
  dev ? ['dev', '--port', port, '--host', '127.0.0.1'] : [], {
    cwd: new URL('../../apps/server/', import.meta.url), silent: true, timeout: 25000,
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
      await wait(6000)
      break
    }
    if (child.exitCode !== null || n === 59) throw new Error('health failed')
  }
} finally {
  child.kill()
}
