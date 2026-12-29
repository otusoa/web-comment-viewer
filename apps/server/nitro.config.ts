import { defineConfig } from 'nitro'
import './load-env'

const trustedOrigins = (
  process.env.ADDITIONAL_TRUSTED_ORIGINS ?? ''
)
  .split(',')
  .map(value => value.trim())
  .filter(Boolean)

const trustedHosts = [
  ...new Set(
    trustedOrigins.map(origin => new URL(origin).hostname),
  ),
]

export default defineConfig({
  compatibilityDate: '2026-12-19',
  serverDir: './',
  // 他の終了フックがログを出す前に OTLP の受付を止める。
  plugins: ['./plugins/logger.ts'],
  // 実行時の計装登録後に読み込めるようバンドルから除外する。
  traceDeps: [
    'pino', '@opentelemetry/api', '@opentelemetry/instrumentation-pino',
    '@opentelemetry/resources', '@opentelemetry/sdk-logs', '@opentelemetry/exporter-logs-otlp-proto',
  ],
  errorHandler: './error-handler.ts',

  publicAssets: [
    { dir: '../web/dist' },
  ],

  features: {
    websocket: true,
  },

  devServer: {
    accessControl: {
      trustedOrigins,
      trustedHosts,
    },
  },
})
