import { once } from 'node:events'
import { createServer } from 'node:http'
import { LoggerProvider } from '@opentelemetry/sdk-logs'
import { afterEach, expect, test, vi } from 'vitest'
import { createBoundedLogs } from '../utils/bounded-logs.ts'

afterEach(() => vi.unstubAllEnvs())

test('公式Exporterだけが503を再試行し、401と部分成功は同一バッチで再送しない', async (t) => {
  const requests: string[] = []
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk)
    const data = Buffer.concat(chunks)
    const marker = ['rejected-marker', 'partial-marker', 'retry-marker'].find(text => data.includes(text))
    if (!marker) {
      res.writeHead(400).end()
      return
    }
    requests.push(marker)
    if (marker === 'rejected-marker') {
      res.writeHead(401).end()
    } else if (marker === 'partial-marker') {
      // ExportLogsServiceResponse.partial_success.rejected_log_records = 1
      res.writeHead(200, { 'content-type': 'application/x-protobuf' }).end(Buffer.from([10, 2, 8, 1]))
    } else if (requests.filter(value => value === 'retry-marker').length === 1) {
      res.writeHead(503, { 'Retry-After': '1' }).end()
    } else {
      res.writeHead(200, { 'content-type': 'application/x-protobuf' }).end()
    }
  }).listen(0, '127.0.0.1')
  t.onTestFinished(() => new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve())
    server.closeAllConnections()
  }))
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('テスト受信器のポートを取得できません')
  vi.stubEnv('OTEL_EXPORTER_OTLP_LOGS_ENDPOINT', `http://127.0.0.1:${address.port}/v1/logs`)
  vi.stubEnv('OTEL_EXPORTER_OTLP_LOGS_COMPRESSION', 'none')

  const buffer = createBoundedLogs(vi.fn())
  const provider = new LoggerProvider({ processors: [buffer.processor] })
  t.onTestFinished(() => provider.shutdown())
  const logger = provider.getLogger('otlp-worker-test')

  logger.emit({ body: 'rejected-marker' })
  await vi.waitFor(() => expect(buffer.snapshot()).toMatchObject({ failures: 1, records: 0 }), { timeout: 3500 })
  logger.emit({ body: 'partial-marker' })
  await vi.waitFor(() => expect(buffer.snapshot()).toMatchObject({ exporterSucceeded: 1, records: 0 }), { timeout: 3500 })
  logger.emit({ body: 'retry-marker' })
  await vi.waitFor(() => expect(buffer.snapshot()).toMatchObject({
    failures: 1, exporterSucceeded: 2, records: 0, workerExits: 0,
  }), { timeout: 3500 })

  expect(requests).toEqual(['rejected-marker', 'partial-marker', 'retry-marker', 'retry-marker'])
})
