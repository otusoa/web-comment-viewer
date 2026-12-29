import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { createOtlpWorker } from './otlp-worker.ts'
import { projectLog } from './log-policy.ts'
import { createBoundedLogs } from './bounded-logs.ts'

const load = createRequire(import.meta.url)
const instanceId = randomUUID()
const levels: Record<number, readonly [number, string]> = {
  10: [1, 'trace'], 20: [5, 'debug'], 30: [9, 'info'],
  40: [13, 'warn'], 50: [17, 'error'], 60: [21, 'fatal'],
}

function startLogs() {
  if (process.env.OTEL_LOGS_EXPORTER !== 'otlp') return
  if (!process.env.OTEL_EXPORTER_OTLP_ENDPOINT && !process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT) return
  const { logs }: typeof import('@opentelemetry/api') = load('@opentelemetry/api')
  const { PinoInstrumentation }: typeof import('@opentelemetry/instrumentation-pino') = load('@opentelemetry/instrumentation-pino')
  const { LoggerProvider, BatchLogRecordProcessor }: typeof import('@opentelemetry/sdk-logs') = load('@opentelemetry/sdk-logs')
  const { resourceFromAttributes }: typeof import('@opentelemetry/resources') = load('@opentelemetry/resources')
  const bounded = process.env.CPLT_OTLP_BUFFER === 'bounded'
    ? createBoundedLogs((state, totals) => {
      process.stderr.write(JSON.stringify({ event: 'otlp.buffer.state', state, ...totals }) + '\n')
    })
    : undefined
  const worker = bounded ? undefined : createOtlpWorker()
  const provider = new LoggerProvider({
    resource: resourceFromAttributes({
      'service.name': 'cp-lt',
      'service.version': process.env.OTEL_SERVICE_VERSION || '1.11.0',
    }),
    processors: [bounded?.processor ?? new BatchLogRecordProcessor({ exporter: worker!.exporter })],
  })
  logs.setGlobalLoggerProvider(provider)
  if (!bounded) new PinoInstrumentation({ disableLogCorrelation: true })
  const emit = bounded && provider.getLogger('cp-lt')
  return {
    provider,
    stop: bounded?.stop ?? worker!.stop,
    snapshot: bounded?.snapshot,
    send: emit && ((record: ReturnType<typeof projectLog>, level: number) => {
      const severity = levels[level]
      if (!severity || !bounded.canEmit()) return
      const { msg, ...attributes } = record
      // 満杯時に SDK レコードを作らず、Pino の標準出力は継続する。
      emit.emit({
        body: msg,
        attributes: { ...attributes, name: 'cp-lt', pid: process.pid, instanceId },
        severityNumber: severity[0],
        severityText: severity[1],
      })
    }),
  }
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
    if (otlp.snapshot) {
      process.stderr.write(JSON.stringify({ event: 'otlp.buffer.final', ...otlp.snapshot() }) + '\n')
    }
    logger.debug({
      event: 'otlp.shutdown.complete',
      durationMs: Math.round(performance.now() - startedAt),
    }, 'ログ転送の終了処理が完了しました')
  }
}
const { pino }: typeof import('pino') = load('pino')
const destination = pino({
  name: 'cp-lt',
  level: process.env.LOG_LEVEL || 'info',
  base: { pid: process.pid, instanceId },
  timestamp: pino.stdTimeFunctions.isoTime,
  hooks: {
    logMethod(args, method, level) {
      const record = projectLog(args[0])
      method.call(this, record)
      otlp?.send?.(record, level)
    },
  },
})

export const logger = {
  trace: destination.trace.bind(destination),
  debug: destination.debug.bind(destination),
  info: destination.info.bind(destination),
  warn: destination.warn.bind(destination),
  error: destination.error.bind(destination),
  fatal: destination.fatal.bind(destination),
}
