import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { LoggerProvider } from '@opentelemetry/sdk-logs'
import { projectLog } from './log-policy.ts'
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
    try {
      await otlp.stop()
    } catch {
      process.stderr.write('{"event":"otlp.shutdown.failed","resource":"worker"}\n')
    }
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
  level: process.env.LOG_LEVEL || 'info',
  base: bindings,
  timestamp: false,
  hooks: {
    logMethod(args, method, level) {
      const record = projectLog(args[0])
      const timestamp = Date.now()
      method.call(this, { ...record, time: new Date(timestamp).toISOString() })
      otlp?.send(record, level, timestamp)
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

// 標準出力を先に用意し、任意のOTLP初期化を本体から分離する。
const otlp = startLogs()
export const logProvider = otlp?.provider
