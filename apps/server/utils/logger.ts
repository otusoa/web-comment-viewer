import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'

const load = createRequire(import.meta.url)

function startLogs() {
  if (process.env.OTEL_LOGS_EXPORTER !== 'otlp') return
  if (!process.env.OTEL_EXPORTER_OTLP_ENDPOINT && !process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT) return
  const { logs }: typeof import('@opentelemetry/api') = load('@opentelemetry/api')
  const { PinoInstrumentation }: typeof import('@opentelemetry/instrumentation-pino') = load('@opentelemetry/instrumentation-pino')
  const { LoggerProvider, BatchLogRecordProcessor }: typeof import('@opentelemetry/sdk-logs') = load('@opentelemetry/sdk-logs')
  const { resourceFromAttributes }: typeof import('@opentelemetry/resources') = load('@opentelemetry/resources')
  const { OTLPLogExporter }: typeof import('@opentelemetry/exporter-logs-otlp-proto') = load('@opentelemetry/exporter-logs-otlp-proto')
  const provider = new LoggerProvider({
    resource: resourceFromAttributes({
      'service.name': 'cp-lt',
      'service.version': process.env.OTEL_SERVICE_VERSION || '1.10.1',
    }),
    processors: [new BatchLogRecordProcessor({ exporter: new OTLPLogExporter() })],
  })
  logs.setGlobalLoggerProvider(provider)
  new PinoInstrumentation({ disableLogCorrelation: true })
  return provider
}

// 計装の登録後に初めて Pino を読み込む。
export const logProvider = startLogs()
const { pino }: typeof import('pino') = load('pino')
export const logger = pino({
  name: 'cp-lt',
  level: process.env.LOG_LEVEL || 'info',
  base: { pid: process.pid, instanceId: randomUUID() },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: { paths: ['password', 'pin', 'cookie', 'authorization', 'token', 'text'], remove: true },
  serializers: { err: () => ({ type: 'Error' }) },
})
