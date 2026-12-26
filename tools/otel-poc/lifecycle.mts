import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { once } from 'node:events'
import assert from 'node:assert/strict'

for (const key of Object.keys(process.env)) if (key.startsWith('OTEL_')) delete process.env[key]
const load = createRequire(new URL('../../apps/server/package.json', import.meta.url))
const { logs } = load('@opentelemetry/api')
const mode = process.argv[2]
const server = createServer((req, res) => {
  console.log('received')
  req.resume()
  res.end()
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const address = server.address()
assert(address && typeof address === 'object')
process.env.OTEL_LOGS_EXPORTER = 'otlp'
process.env.OTEL_EXPORTER_OTLP_ENDPOINT = 'http://127.0.0.1:' + address.port
try {
  if (mode === 'disable') {
    const { LoggerProvider, SimpleLogRecordProcessor, InMemoryLogRecordExporter } = load('@opentelemetry/sdk-logs')
    const exporter = new InMemoryLogRecordExporter()
    const provider = new LoggerProvider({ processors: [new SimpleLogRecordProcessor({ exporter })] })
    logs.setGlobalLoggerProvider(provider)
    const instrumentation = new (load('@opentelemetry/instrumentation-pino').PinoInstrumentation)()
    const logger = load('pino')()
    logger.info('before')
    instrumentation.disable()
    logger.info('existing')
    load('pino')().info('new')
    await provider.forceFlush()
    console.log('sent', exporter.getFinishedLogRecords().map((r: { body: unknown }) => r.body))
    await provider.shutdown()
  } else {
    if (mode === 'invalid') process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT = 'http://[invalid'
    const url = new URL('../../apps/server/utils/logger.ts', import.meta.url)
    const first = await import(url.href)
    first.logger.info('first')
    console.log('first registered', logs.getLoggerProvider() === first.logProvider)
    await first.logProvider.shutdown()
    if (mode === 'reload') {
      const second = await import(url.href + '?reload')
      console.log('second registered', logs.getLoggerProvider() === second.logProvider)
      second.logger.info('second')
      await second.logProvider.shutdown()
    }
  }
} catch (error) {
  console.log('trial failed', error instanceof Error ? error.name : 'unknown')
  process.exitCode = 1
} finally {
  server.close()
}
