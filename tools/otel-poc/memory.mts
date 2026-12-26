import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'

const mode = process.argv[2]
assert(['pino', 'instrument', 'ok', 'fail'].includes(mode) && global.gc)
for (const key of Object.keys(process.env)) if (key.startsWith('OTEL_')) delete process.env[key]
const load = createRequire(new URL('../../apps/server/package.json', import.meta.url))
let requests = 0
const server = createServer((req, res) => {
  requests++
  req.resume()
  res.writeHead(mode === 'fail' ? 500 : 200).end()
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const addr = server.address()
assert(addr && typeof addr === 'object')
let provider
if (mode === 'ok' || mode === 'fail') {
  const { LoggerProvider, BatchLogRecordProcessor } = load('@opentelemetry/sdk-logs')
  const { OTLPLogExporter } = load('@opentelemetry/exporter-logs-otlp-proto')
  const exporter = new OTLPLogExporter({ url: 'http://127.0.0.1:' + addr.port + '/v1/logs' })
  provider = new LoggerProvider({ processors: [new BatchLogRecordProcessor({ exporter })] })
  load('@opentelemetry/api').logs.setGlobalLoggerProvider(provider)
}
if (mode !== 'pino') new (load('@opentelemetry/instrumentation-pino').PinoInstrumentation)({ disableLogCorrelation: true })
const pino = load('pino')
// 既定の標準出力と、出力だけを捨てる対照群を比較する。
const sink = process.argv[3] === 'discard' ? { write() { return true } } : undefined
const logger = pino({ timestamp: pino.stdTimeFunctions.isoTime, base: { name: 'cp-lt' } }, sink)
function sample() {
  const { rss, heapUsed, external } = process.memoryUsage()
  return [rss, heapUsed, external, process.stdout.writableLength].map(x => Math.round(x / 104857.6) / 10)
}
global.gc()
console.error(mode, sink ? 'discard' : 'stdout', sample())
for (let round = 1; round <= 6; round++) {
  for (let i = 0; i < 50000; i++) logger.info({ event: 'nitro.start' }, 'Nitro を起動しました')
  const immediate = sample()
  await provider?.forceFlush()
  await wait(1500)
  const idle = sample()
  global.gc()
  console.error(JSON.stringify([round, immediate, idle, sample(), requests]))
}
await provider?.shutdown()
server.close()
