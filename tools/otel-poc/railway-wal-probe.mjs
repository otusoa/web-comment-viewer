import { createServer } from 'node:http'
import { gunzipSync } from 'node:zlib'

const marker = 'poc.macstage.wal'
const upstream = process.env.POC_COLLECTOR
const sink = createServer(async (req, res) => {
  if (req.url === '/health') {
    res.end('ok')
    return
  }
  if (req.method !== 'POST' || req.url !== '/v1/logs') {
    res.writeHead(404).end()
    return
  }
  const parts = []
  for await (const chunk of req) parts.push(chunk)
  const data = Buffer.concat(parts)
  const body = req.headers['content-encoding'] === 'gzip' ? gunzipSync(data) : data
  const matched = body.includes(marker)
  const blocked = process.env.POC_BLOCK === '1'
  console.log(JSON.stringify({ stage: blocked ? 'blocked' : 'received', matched }))
  res.writeHead(blocked ? 503 : 200, { 'content-type': 'application/x-protobuf' }).end()
})

sink.listen(Number(process.env.PORT ?? 8080), '::')
if (process.env.POC_SEND === '1' && upstream) {
  const stringValue = value => ({ stringValue: value })
  const body = { resourceLogs: [{
    resource: { attributes: [{ key: 'service.name', value: stringValue('cp-lt') }] },
    scopeLogs: [{ logRecords: [{
      body: stringValue(marker), attributes: [{ key: 'event', value: stringValue(marker) }],
    }] }],
  }] }
  try {
    const health = await fetch(new URL('/health', upstream), { signal: AbortSignal.timeout(5000) })
    console.log(JSON.stringify({ stage: 'collector-health', status: health.status }))
    const target = new URL('/v1/logs', upstream)
    target.port = '4318'
    const response = await fetch(target, {
      body: JSON.stringify(body), method: 'POST', headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(5000),
    })
    console.log(JSON.stringify({ stage: 'collector-accepted', status: response.status, reply: await response.json() }))
  } catch (error) {
    console.error(JSON.stringify({ stage: 'probe-failed', code: error.cause?.code ?? error.name }))
  }
}
