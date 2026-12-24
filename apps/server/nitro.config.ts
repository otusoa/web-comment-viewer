import { defineConfig } from 'nitro'
import './load-env'

export default defineConfig({
  compatibilityDate: '2026-12-19',
  serverDir: './',
  errorHandler: './error-handler.ts',
  publicAssets: [{ dir: '../web/dist' }],
  features: { websocket: true },
})
