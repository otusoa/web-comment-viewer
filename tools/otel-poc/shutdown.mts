import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'

// end がメインスレッドを止めても受信側の時計は進むよう別プロセスに分ける。
if (!process.send) {
  const server = createServer((req, res) => {
    req.resume()
    console.log('received', req.url, req.headers['content-type'])
    setTimeout(() => res.end(), Number(process.argv[2] ?? 3000)).unref()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('listen')
  const child = fork(import.meta.filename, [String(address.port)], { timeout: 15000 })
  const [code] = await once(child, 'exit')
  server.close()
  process.exitCode = code ?? 1
} else {
  const require = createRequire(new URL('../../apps/server/package.json', import.meta.url))
  const pino = require('pino')
  const stream = pino.transport({
    target: require.resolve('pino-opentelemetry-transport'),
    worker: { autoEnd: false, env: {
      OTEL_NODE_RESOURCE_DETECTORS: 'none',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:' + process.argv[2],
      OTEL_EXPORTER_OTLP_TIMEOUT: '5000',
    } },
  })
  const logger = pino(stream)
  await once(stream, 'ready')
  logger.info('synthetic')
  await wait(100)
  const start = performance.now()
  setTimeout(() => console.log('timerMs', Math.round(performance.now() - start)), 1000)
  stream.end()
  console.log('endMs', Math.round(performance.now() - start))
}
