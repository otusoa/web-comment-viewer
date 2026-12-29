import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { LoggerProvider } from '@opentelemetry/sdk-logs'
import { logLevel, projectLog, rejectionLevels } from './log-policy.ts'
import { createRejectionLogs } from './rejection-logs.ts'
import { createBoundedLogs } from './bounded-logs.ts'

const load = createRequire(import.meta.url)
const instanceId = randomUUID()
const bindings = { name: 'cp-lt', pid: process.pid, instanceId }
const levels: Record<number, readonly [number, string]> = {
  10: [1, 'trace'], 20: [5, 'debug'], 30: [9, 'info'],
  40: [13, 'warn'], 50: [17, 'error'], 60: [21, 'fatal'],
}

function validOtlpSettings() {
  const endpoint = process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT || process.env.OTEL_EXPORTER_OTLP_ENDPOINT
  const protocol = process.env.OTEL_EXPORTER_OTLP_LOGS_PROTOCOL || process.env.OTEL_EXPORTER_OTLP_PROTOCOL
  const url = endpoint && URL.parse(endpoint)
  return url && (url.protocol === 'http:' || url.protocol === 'https:')
    && !url.username && !url.password && !url.search && !url.hash
    && (!protocol || protocol === 'http/protobuf')
}

function reportInitializationFailure(reason: 'invalid_settings' | 'initialization_failed') {
  process.stderr.write(JSON.stringify({ event: 'otlp.initialization.failed', reason }) + '\n')
}

function readOtlpHeadersFile(path: string) {
  if (process.env.OTEL_EXPORTER_OTLP_HEADERS || process.env.OTEL_EXPORTER_OTLP_LOGS_HEADERS) {
    throw new Error('OTLPヘッダーの設定元が重複しています')
  }
  const headers = readFileSync(path, 'utf8').trim()
  // Secretには標準OTLPヘッダー変数と同じ形式でBasic認証ヘッダーを1個指定する。
  const match = /^authorization=([^\r\n,]+)$/i.exec(headers)
  if (!match || !/^Basic [A-Za-z0-9+/]+={0,2}$/i.test(decodeURIComponent(match[1]))) {
    throw new Error('OTLP認証ヘッダーの形式が不正です')
  }
  return headers
}

function startLogs() {
  if (process.env.OTEL_LOGS_EXPORTER !== 'otlp') return
  if (!validOtlpSettings()) {
    reportInitializationFailure('invalid_settings')
    return
  }

  let headersFromFile: string | undefined
  const headersFile = process.env.CPLT_OTLP_HEADERS_FILE
  if (headersFile) {
    try {
      headersFromFile = readOtlpHeadersFile(headersFile)
    } catch {
      reportInitializationFailure('invalid_settings')
      return
    }
  }

  let bounded: ReturnType<typeof createBoundedLogs> | undefined
  let provider: LoggerProvider | undefined
  try {
    const { LoggerProvider }: typeof import('@opentelemetry/sdk-logs') = load('@opentelemetry/sdk-logs')
    const { resourceFromAttributes }: typeof import('@opentelemetry/resources') = load('@opentelemetry/resources')
    const resource = resourceFromAttributes({
      'service.name': bindings.name,
      'service.version': process.env.OTEL_SERVICE_VERSION || '1.11.0',
    })
    const buffer = bounded = createBoundedLogs((state, totals) => {
      process.stderr.write(JSON.stringify({ event: 'otlp.buffer.state', state, ...totals }) + '\n')
    }, headersFromFile)
    provider = new LoggerProvider({ resource, processors: [buffer.processor] })
    const emitter = provider.getLogger(bindings.name)
    return {
      provider,
      stop: buffer.stop,
      snapshot: buffer.snapshot,
      send(record: ReturnType<typeof projectLog>, level: number, timestamp: number) {
        const severity = levels[level]
        if (!severity || !buffer.canEmit()) return
        const { msg, ...attributes } = record
        emitter.emit({
          body: msg,
          timestamp,
          attributes: { ...attributes, ...bindings },
          severityNumber: severity[0],
          severityText: severity[1],
        })
      },
    }
  } catch {
    reportInitializationFailure('initialization_failed')
    // 初期化に失敗した経路から送信を続けないよう、先にキューとWorkerを停止する。
    logShutdown = disposeFailedInitialization(bounded, provider)
  }
}

async function disposeFailedInitialization(
  bounded: ReturnType<typeof createBoundedLogs> | undefined,
  provider: LoggerProvider | undefined,
) {
  try {
    await bounded?.stop()
  } catch {
    process.stderr.write('{"event":"otlp.initialization.cleanup_failed","resource":"worker"}\n')
  }
  try {
    await provider?.shutdown()
  } catch {
    process.stderr.write('{"event":"otlp.initialization.cleanup_failed","resource":"provider"}\n')
  }
}

let logShutdown: Promise<void> | undefined

export function shutdownLogs() {
  rejections.stop()
  return logShutdown ??= flushAndStop()
}

async function flushAndStop() {
  if (!otlp) return
  const startedAt = performance.now()
  try {
    await otlp.provider.shutdown()
  } catch {
    logger.warn({ event: 'otlp.shutdown.failed' }, 'ログ転送の終了に失敗しました')
  } finally {
    try {
      await otlp.stop()
    } catch {
      process.stderr.write('{"event":"otlp.shutdown.failed","resource":"worker"}\n')
    }
    const totals = otlp.snapshot()
    if (totals.shutdownTimedOut) {
      logger.warn({ event: 'otlp.shutdown.timeout' }, 'ログ転送の終了期限に達しました')
    }
    process.stderr.write(JSON.stringify({ event: 'otlp.buffer.final', ...totals }) + '\n')
    logger.debug({
      event: 'otlp.shutdown.complete',
      durationMs: Math.round(performance.now() - startedAt),
    }, 'ログ転送の終了処理が完了しました')
  }
}
const { pino }: typeof import('pino') = load('pino')
const destination = pino({
  level: process.env.LOG_LEVEL || 'info',
  base: bindings,
  timestamp: false,
})

function emit(record: ReturnType<typeof projectLog>, level: number) {
  const name = levels[level]?.[1] as keyof typeof logger | undefined
  if (!name || !destination.isLevelEnabled(name)) return
  const timestamp = Date.now()
  try { destination[name]({ ...record, time: new Date(timestamp).toISOString() }) } catch { /* 標準出力の障害を分離する。 */ }
  try { otlp?.send(record, level, timestamp) } catch { /* OTLPの障害を分離する。 */ }
}

const rejections = createRejectionLogs(emit)

function log(level: number): typeof destination.info {
  return (input: unknown) => {
    try {
      const record = projectLog(input)
      const severity = logLevel(String(record.event)) ?? level
      const name = levels[severity]?.[1]
      if (!name || !destination.isLevelEnabled(name)) return
      if (Object.hasOwn(rejectionLevels, String(record.event))) rejections.record(record, severity)
      else emit(record, severity)
    } catch { /* 投影と配送の例外を本体へ波及させない。 */ }
  }
}

export const logger = {
  trace: log(10), debug: log(20), info: log(30),
  warn: log(40), error: log(50), fatal: log(60),
}

// 標準出力を先に用意し、任意のOTLP初期化を本体から分離する。
const otlp = startLogs()
export const logProvider = otlp?.provider
