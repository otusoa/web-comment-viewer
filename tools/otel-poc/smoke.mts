// 外部送信は明示指定時のみ。既存の環境変数から別の転送先を継承しない。
const cloud = process.argv.includes('--grafana')
const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT
const headers = process.env.OTEL_EXPORTER_OTLP_HEADERS
for (const key of Object.keys(process.env)) if (key.startsWith('OTEL_')) delete process.env[key]
if (cloud) {
  if (!endpoint || !/^https:\/\/otlp-gateway[\w-]*\.grafana\.net\/otlp\/?$/.test(endpoint) || !headers) {
    throw new Error('Grafana Cloud の接続設定を確認してください')
  }
  process.env.OTEL_EXPORTER_OTLP_ENDPOINT = endpoint
  process.env.OTEL_EXPORTER_OTLP_HEADERS = headers
} else {
  process.env.OTEL_EXPORTER_OTLP_ENDPOINT = 'http://127.0.0.1:14318'
}
process.env.OTEL_LOGS_EXPORTER = 'otlp'
process.env.LOG_LEVEL = 'trace'
const { logger, logProvider } = await import('../../apps/server/utils/logger.ts')
for (const level of ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const) {
  logger[level]({ event: 'nitro.start', password: 'CANARY_PASSWORD', err: new Error('CANARY_ERROR') }, 'PoC ' + level)
}
await logProvider?.shutdown()
