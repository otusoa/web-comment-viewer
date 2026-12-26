import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'

// 受信・タイマーの両方を同一イベントループで動かし、同期停止を検出する。
const mode = process.argv[2] ?? '200'
let requests = 0
let bytes = 0
const server = createServer(async (req, res) => {
  requests++
  for await (const chunk of req) {
    bytes += chunk.length
    assert(!chunk.includes('CANARY'))
  }
  if (mode === 'reset') return res.destroy()
  if (mode === 'slow') await wait(3000)
  if (mode === 'timeout') return
  res.writeHead(mode === 'slow' || mode === 'storm' ? 200 : Number(mode)).end()
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const addr = server.address()
assert(addr && typeof addr === 'object')
for (const key of Object.keys(process.env)) if (key.startsWith('OTEL_')) delete process.env[key]
Object.assign(process.env, {
  OTEL_LOGS_EXPORTER: 'otlp', OTEL_EXPORTER_OTLP_TIMEOUT: '5000',
  OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:' + addr.port, LOG_LEVEL: 'trace',
})
const { logger, logProvider } = await import('../../apps/server/utils/logger.ts')
assert(logProvider)
const rss = () => Math.round(process.memoryUsage.rss() / 1048576)
const memory = [rss()]
if (mode === 'storm') {
  for (let round = 1; round <= 6; round++) {
    for (let i = 0; i < 50000; i++) logger.info({ event: 'nitro.start' }, 'Nitro を起動しました')
    const peakSample = rss()
    await logProvider.forceFlush()
    await wait(1500)
    const idle = rss()
    global.gc?.()
    console.error(JSON.stringify({ round, peakSample, idle, afterGc: rss(), heapMiB: Math.round(process.memoryUsage().heapUsed / 1048576), requests }))
  }
}
const count = mode === 'storm' ? 300000 : 6
if (mode !== 'storm') for (let i = 0; i < count; i++) {
  logger.info({ event: 'nitro.start', password: 'CANARY' }, 'Nitro を起動しました')
}
const start = performance.now()
const elapsed = () => Math.round(performance.now() - start)
const timer = wait(1000).then(elapsed)
const pending = logProvider.shutdown()
const returnMs = elapsed()
await pending
const shutdownMs = elapsed()
const timerMs = await timer
server.closeAllConnections()
server.close()
console.error(JSON.stringify({ mode, count, requests, bytes, returnMs, timerMs, shutdownMs, memory }))
assert(requests > 0 && timerMs < 1500)
