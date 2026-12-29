import { once } from 'node:events'
import { createServer } from 'node:http'
import { LoggerProvider } from '@opentelemetry/sdk-logs'
import { afterEach, expect, test, vi } from 'vitest'
import { createBoundedLogs } from '../utils/bounded-logs.ts'
import { projectLog } from '../utils/log-policy.ts'

afterEach(() => vi.unstubAllEnvs())

test('公式Exporterだけが503を再試行し、401と部分成功は同一バッチで再送しない', { timeout: 15000 }, async (t) => {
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
  await vi.waitFor(() => expect(buffer.snapshot()).toMatchObject({ failures: 1, records: 0 }), { timeout: 5000 })
  logger.emit({ body: 'partial-marker' })
  await vi.waitFor(() => expect(buffer.snapshot()).toMatchObject({ exporterSucceeded: 1, records: 0 }), { timeout: 3500 })
  logger.emit({ body: 'retry-marker' })
  await vi.waitFor(() => expect(buffer.snapshot()).toMatchObject({
    failures: 1, exporterSucceeded: 2, records: 0, workerExits: 0,
  }), { timeout: 3500 })

  expect(requests).toEqual(['rejected-marker', 'partial-marker', 'retry-marker', 'retry-marker'])
})

test.for(['env', 'file'])('Basic認証付きの既定最大バッチをProtobufで送る（%s）', { timeout: 10000 }, async (source, t) => {
  const auth = 'Basic ' + Buffer.from('phase3c:dummy-secret').toString('base64')
  const header = 'authorization=' + encodeURIComponent(auth)
  const received: { size: number, records: number, authenticated: boolean, protobuf: boolean }[] = []
  const marker = '共同ホストの認証設定を更新しました'
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    const authenticated = req.headers.authorization === auth
    const protobuf = req.url === '/v1/logs' && req.headers['content-type'] === 'application/x-protobuf'
    received.push({ size: body.length, records: body.toString().split(marker).length - 1, authenticated, protobuf })
    res.writeHead(authenticated && protobuf ? 200 : 401, { 'content-type': 'application/x-protobuf' }).end()
  }).listen(0, '127.0.0.1')
  t.onTestFinished(() => new Promise<void>(resolve => {
    server.close(() => resolve())
    server.closeAllConnections()
  }))
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('テスト受信器のポートを取得できません')
  vi.stubEnv('OTEL_EXPORTER_OTLP_LOGS_ENDPOINT', `http://127.0.0.1:${address.port}/v1/logs`)
  vi.stubEnv('OTEL_EXPORTER_OTLP_LOGS_COMPRESSION', 'none')
  vi.stubEnv('OTEL_EXPORTER_OTLP_HEADERS', source === 'env' ? header : undefined)
  vi.stubEnv('OTEL_EXPORTER_OTLP_LOGS_HEADERS', undefined)
  vi.stubEnv('CPLT_OTLP_BATCH_SIZE', undefined)

  const buffer = createBoundedLogs(vi.fn(), source === 'file' ? header : undefined)
  const provider = new LoggerProvider({ processors: [buffer.processor] })
  t.onTestFinished(() => provider.shutdown())
  const logger = provider.getLogger('cp-lt')
  const { msg, ...attributes } = projectLog({
    event: 'cohost.changed', channel: 'participant', role: 'operator',
    hours: Number.MAX_SAFE_INTEGER, isOpen: true, pinEnabled: true, regenerate: true,
    revoke: true, commentsPaused: true, changed: true, reconnecting: true,
  })
  for (let i = 0; i < 256; i++) {
    logger.emit({
      body: msg, severityNumber: 9, severityText: 'info',
      attributes: { ...attributes, name: 'cp-lt', instanceId: '11111111-1111-4111-8111-111111111111', pid: process.pid },
    })
  }
  await vi.waitFor(() => expect(buffer.snapshot()).toMatchObject({ exporterSucceeded: 256, records: 0 }), { timeout: 5000 })
  expect(received).toEqual([{ size: expect.any(Number), records: 256, authenticated: true, protobuf: true }])
  expect(received[0].size).toBeLessThan(1024 * 1024)
  console.info(`OTLP Protobuf: ${source}, ${received[0].size} bytes / 256 records`)
})
