import { defineConfig } from 'nitro'
import './load-env'

export default defineConfig({
  compatibilityDate: '2026-12-19',
  serverDir: './',
  publicAssets: [{ dir: '../web/dist' }],
  features: { websocket: true },
})
