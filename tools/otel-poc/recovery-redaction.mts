import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { recoveryBuffer, safeLog } from './recovery-buffer.mts'

const endpoint = 'http://127.0.0.1:14320'
const error = new Error('ERROR_MESSAGE')
error.stack = 'ERROR_STACK'
const fixture = {
  event: 'nitro.start',
  request: { password: 'NESTED_PASSWORD', nested: { token: 'NESTED_TOKEN' } },
  entries: [{ cookie: 'ARRAY_COOKIE' }],
  headers: { Authorization: 'AUTH_HEADER' },
  err: error,
  msg: 'BODY_SECRET',
}

if (process.argv[2] === 'baseline') {
  const { logger, shutdownLogs } = await import('../../apps/server/utils/logger.ts')
  logger.info(fixture, fixture.msg)
  logger.warn({ ...fixture, event: 'BODY_SECRET' }, 'BODY_SECRET')
  logger.error({ event: 'nitro.close', get request() { throw new Error('この属性は読み取らない') } })
  await shutdownLogs()
} else {
const { pino } = createRequire(import.meta.url)('pino')
const sink = fork(new URL('./recovery-sink.mts', import.meta.url), ['14320'])
await once(sink, 'message')
const pack = async () => fetch(endpoint).then(response => response.json())
const originalStdout: string[] = []
const safeStdout: string[] = []

try {
  const child = fork(new URL(import.meta.url), ['baseline'], {
    silent: true,
    env: { ...process.env, OTEL_LOGS_EXPORTER: 'otlp', OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: endpoint + '/v1/logs' },
  })
  child.stdout!.on('data', data => originalStdout.push(String(data)))
  child.stderr!.resume()
  const [code] = await once(child, 'close')
  assert.equal(code, 0)
  const baseline = await pack()
  const originalOtlp = Object.keys(baseline.signatures)
  const markers = ['NESTED_PASSWORD', 'NESTED_TOKEN', 'ARRAY_COOKIE', 'AUTH_HEADER', 'BODY_SECRET', 'ERROR_MESSAGE', 'ERROR_STACK']
  const originalStdoutMarkers = markers.filter(marker => originalStdout.some(line => line.includes(marker)))
  assert.deepEqual(originalStdoutMarkers, [])
  assert.deepEqual(originalOtlp, [])
  assert.match(originalStdout.join(''), /"event":"nitro.start"/)
  assert.match(originalStdout.join(''), /"event":"log.unclassified"/)
  assert.match(originalStdout.join(''), /"event":"nitro.close"/)
  assert.ok(baseline.requests > 0)

  const projection = safeLog(fixture)
  const safeLogger = pino({}, { write: (line: string) => safeStdout.push(line) })
  safeLogger.info(projection)
  const buffer = recoveryBuffer(endpoint + '/v1/logs', () => {})
  buffer.add({ body: { stringValue: projection.msg }, attributes: [{ key: 'event', value: { stringValue: projection.event } }] })
  assert.equal((await buffer.shutdown()).sent, 1)
  assert.ok(safeStdout.every(line => markers.every(marker => !line.includes(marker))))
  const projected = await pack()
  assert.equal(projected.requests, baseline.requests + 1)
  assert.deepEqual(projected.signatures, baseline.signatures)
  console.log(JSON.stringify({ originalStdoutMarkers, originalOtlp, projectedStdout: [], projectedOtlp: [] }))
} finally {
  sink.kill()
}
}
