import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { pino } from 'pino'

function openTransport() {
  if (process.env.OTEL_LOGS_EXPORTER !== 'otlp' || !process.env.OTEL_EXPORTER_OTLP_ENDPOINT) return
  try {
    const stream = pino.transport({
      target: createRequire(import.meta.url).resolve('pino-opentelemetry-transport'),
      worker: {
        autoEnd: false,
        env: {
          OTEL_NODE_RESOURCE_DETECTORS: 'none',
          OTEL_EXPORTER_OTLP_ENDPOINT: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
        },
      },
      options: { resourceAttributes: { 'service.name': 'cp-lt' } },
    })
    stream.on('error', () => console.warn('otlp.worker.failed'))
    return stream
  } catch {
    console.warn('otlp.init.failed')
  }
}

const transport = openTransport()
export const logger = pino({
  name: 'cp-lt',
  level: process.env.LOG_LEVEL || 'info',
  // 開発中の再読み込みでは同じプロセス内で Nitro が起動し直すことがある。
  base: { pid: process.pid, instanceId: randomUUID() },
  timestamp: pino.stdTimeFunctions.isoTime,
}, transport ? pino.multistream([
  { level: 'trace', stream: process.stdout },
  { level: 'trace', stream: transport },
]) : process.stdout)
