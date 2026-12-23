import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempDisposableSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { randomBytes } from 'node:crypto'

export type Sample = { seconds: number, cpu: number, rss: number }

// Nitro の子プロセスだけで計測し、負荷生成側の CPU とメモリを除外する。
if (process.env.DANBENCH_CHILD === '1' && process.send) {
  let previous = process.cpuUsage()
  let last = performance.now()
  let start = last
  process.once('disconnect', () => process.exit())
  function sample() {
    const current = process.cpuUsage()
    const now = performance.now()
    process.send?.({
      seconds: (now - start) / 1000,
      cpu: (current.user + current.system - previous.user - previous.system) / (now - last) / 10,
      rss: process.memoryUsage.rss() / 2 ** 20,
    })
    previous = current
    last = now
  }
  process.once('message', () => {
    previous = process.cpuUsage()
    start = last = performance.now()
    setInterval(sample, 500).unref()
    // Nitro の終了後に計測用 IPC だけでプロセスが残るのを防ぐ。
    process.channel?.unref()
  })
}

export async function withServer(run: (origin: string, password: string, samples: Sample[]) => Promise<void>) {
  const host = '127.0.0.1'
  const listener = createServer().listen(0, host)
  await once(listener, 'listening')
  const address = listener.address()
  listener.close()
  await once(listener, 'close')
  if (!address || typeof address === 'string') throw Error('ポートを確保できません')
  const port = String(address.port)
  const origin = 'http://' + host + ':' + port
  const secret = () => randomBytes(32).toString('hex')
  const password = secret()
  const dir = mkdtempDisposableSync(join(tmpdir(), 'danbench-'))
  const samples: Sample[] = []
  try {
    const child = fork('.output/server/index.mjs', [], {
      cwd: new URL('../../apps/server/', import.meta.url),
      execArgv: ['--import', import.meta.url], silent: true, windowsHide: true,
      env: {
        ...process.env, DANBENCH_CHILD: '1', NODE_ENV: 'production',
        HOST: host, NITRO_HOST: host, PORT: port, NITRO_PORT: port,
        DATABASE_URL: 'file:' + join(dir.path, 'bench.sqlite'),
        ADMIN_USERNAME: 'tester', ADMIN_PASSWORD: password, TURNSTILE_ENABLED: 'false',
        BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: secret(), VENUE_ENCRYPTION_KEY: secret(),
      },
    })
    child.stdout?.resume()
    child.stderr?.pipe(process.stderr)
    child.on('message', (sample: Sample) => {
      if (Number.isFinite(sample?.cpu)) samples.push(sample)
    })
    const exited = once(child, 'exit')
    const stop = () => child.kill()
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    try {
      for (let i = 0; i < 150 && child.exitCode === null && !child.signalCode; i++) {
        const ok = await fetch(origin + '/api/health', { signal: AbortSignal.timeout(500) })
          .then(async r => r.ok && (await r.json() as { status: string }).status === 'ok').catch(() => false)
        if (ok) {
          child.send('start')
          return await run(origin, password, samples)
        }
        await wait(100)
      }
      throw Error('起動できません。pnpm build の成功を確認してください')
    } finally {
      process.off('SIGINT', stop)
      process.off('SIGTERM', stop)
      stop()
      await exited
    }
  } finally {
    dir.remove()
  }
}
