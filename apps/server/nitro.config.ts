import { defineConfig } from 'nitro'

export default defineConfig({
  compatibilityDate: '2026-12-19',
  serverDir: './',
  features: { websocket: true },
})
