import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { createOtlpWorker } from './otlp-worker.ts'

const load = createRequire(import.meta.url)

function startLogs() {
  if (process.env.OTEL_LOGS_EXPORTER !== 'otlp') return
  if (!process.env.OTEL_EXPORTER_OTLP_ENDPOINT && !process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT) return
  const { logs }: typeof import('@opentelemetry/api') = load('@opentelemetry/api')
  const { PinoInstrumentation }: typeof import('@opentelemetry/instrumentation-pino') = load('@opentelemetry/instrumentation-pino')
  const { LoggerProvider, BatchLogRecordProcessor }: typeof import('@opentelemetry/sdk-logs') = load('@opentelemetry/sdk-logs')
  const { resourceFromAttributes }: typeof import('@opentelemetry/resources') = load('@opentelemetry/resources')
  const { exporter, stop } = createOtlpWorker()
  const provider = new LoggerProvider({
    resource: resourceFromAttributes({
      'service.name': 'cp-lt',
      'service.version': process.env.OTEL_SERVICE_VERSION || '1.11.0',
    }),
    processors: [new BatchLogRecordProcessor({ exporter })],
  })
  logs.setGlobalLoggerProvider(provider)
  new PinoInstrumentation({ disableLogCorrelation: true })
  return { provider, stop }
}

// 計装の登録後に初めて Pino を読み込む。
const otlp = startLogs()
export const logProvider = otlp?.provider

let logShutdown: Promise<void> | undefined

export function shutdownLogs() {
  return logShutdown ??= flushAndStop()
}

async function flushAndStop() {
  if (!otlp) return
  const startedAt = performance.now()
  // 期限に達したら通信と再試行が動く Worker 自体を終了し、SDK の完了まで待つ。
  const timer = setTimeout(() => {
    logger.warn({ event: 'otlp.shutdown.timeout' }, 'ログ転送の終了期限に達しました')
    void otlp.stop().catch(() => {})
  }, 1000)
  try {
    await otlp.provider.shutdown()
  } catch {
    logger.warn({ event: 'otlp.shutdown.failed' }, 'ログ転送の終了に失敗しました')
  } finally {
    clearTimeout(timer)
    await otlp.stop()
    logger.debug({
      event: 'otlp.shutdown.complete',
      durationMs: Math.round(performance.now() - startedAt),
    }, 'ログ転送の終了処理が完了しました')
  }
}
const { pino }: typeof import('pino') = load('pino')
export const logger = pino({
  name: 'cp-lt',
  level: process.env.LOG_LEVEL || 'info',
  base: { pid: process.pid, instanceId: randomUUID() },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: { paths: ['password', 'pin', 'cookie', 'authorization', 'token', 'text'], remove: true },
  serializers: { err: () => ({ type: 'Error' }) },
})
