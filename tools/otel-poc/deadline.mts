import { Agent, createServer } from 'node:http'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'

// アプリと同じ公開APIで、送信中に終了したときの動作を比較する。
for (const key of Object.keys(process.env)) if (key.startsWith('OTEL_')) delete process.env[key]
const load = createRequire(new URL('../../apps/server/package.json', import.meta.url))
const { logs } = load('@opentelemetry/api')
const { PinoInstrumentation } = load('@opentelemetry/instrumentation-pino')
const { LoggerProvider, BatchLogRecordProcessor, SimpleLogRecordProcessor } = load('@opentelemetry/sdk-logs')
const { OTLPLogExporter } = load('@opentelemetry/exporter-logs-otlp-proto')
const mode = process.argv[2]
const agent = new Agent({ keepAlive: true })
const start = performance.now()
const ms = () => Math.round(performance.now() - start)
const server = createServer((req, res) => {
  req.resume()
  console.log('received', ms())
  if (mode === 'retry') res.writeHead(503, { 'Retry-After': '3' }).end()
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const addr = server.address()
assert(addr && typeof addr !== 'string')
const url = 'http://127.0.0.1:' + addr.port + '/v1/logs'
const controller = new AbortController()
// 調査用。OTLPの符号化は行わず、送信処理の中断可否だけを比較する。
const exporter = mode.startsWith('cancel') ? {
  export(_records: unknown[], done: (result: { code: number }) => void) {
    fetch(url, { method: 'POST', signal: controller.signal })
      .then(() => done({ code: 0 }), () => done({ code: 1 }))
  },
  async forceFlush() {},
  async shutdown() { controller.abort() },
} : new OTLPLogExporter({
  url,
  timeoutMillis: 5000, httpAgentOptions: async () => agent,
})
const Processor = mode.endsWith('simple') ? SimpleLogRecordProcessor : BatchLogRecordProcessor
const provider = new LoggerProvider({ processors: [new Processor({
  exporter, exportTimeoutMillis: mode === 'processor' ? 500 : 30000, scheduledDelayMillis: 50,
})] })
logs.setGlobalLoggerProvider(provider)
new PinoInstrumentation({ disableLogCorrelation: true })
const logger = load('pino')()
const first = once(server, 'request')
logger.info('start')
await first
await wait(50)
if (mode.startsWith('queued')) logger.info('close')
const pending = provider.shutdown()
logger.info('stdout after shutdown')
console.log('shutdown', ms())
const timer = setTimeout(() => {
  console.log('budget', ms(), process.getActiveResourcesInfo())
  if (mode === 'destroy' || mode === 'retry') agent.destroy()
  if (mode.startsWith('cancel')) controller.abort()
}, 1000)
await pending
console.log('completed', ms())
clearTimeout(timer)
server.close()
server.closeAllConnections()
