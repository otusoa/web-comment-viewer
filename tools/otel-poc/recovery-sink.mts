import { createServer } from 'node:http'
import { gunzipSync } from 'node:zlib'

let mode = 'ok'
const seen = new Set<string>()
let duplicates = 0
let requests = 0
const phases: Record<string, number> = {}
const signatures: Record<string, number> = {}
const markers = ['NESTED_PASSWORD', 'NESTED_TOKEN', 'ARRAY_COOKIE', 'AUTH_HEADER', 'BODY_SECRET', 'ERROR_MESSAGE', 'ERROR_STACK']
const server = createServer(async (request, response) => {
  if (request.method === 'GET') {
    response.end(JSON.stringify({ unique: seen.size, duplicates, phases, signatures, requests }))
    return
  }
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  if (mode === 'timeout') return
  if (mode === '503') {
    response.writeHead(503).end()
    return
  }
  const raw = Buffer.concat(chunks)
  const body = (request.headers['content-encoding'] === 'gzip' ? gunzipSync(raw) : raw).toString()
  requests++
  for (const marker of markers) if (body.includes(marker)) signatures[marker] = (signatures[marker] ?? 0) + 1
  for (const event of body.matchAll(/poc\.test\.([a-z]+)\.\d+/g)) {
    if (seen.has(event[0])) duplicates++
    else phases[event[1]] = (phases[event[1]] ?? 0) + 1
    seen.add(event[0])
  }
  if (mode === 'lost') {
    mode = 'ok'
    response.destroy()
    return
  }
  response.setHeader('content-type', 'application/json')
  // Protobuf の空レスポンスと JSON の空レスポンスは別の形式で返す。
  response.end(request.headers['content-type'] === 'application/x-protobuf' ? undefined : '{}')
})

process.on('message', (value: string) => {
  if (value === 'offline') {
    server.close(() => process.send?.('offline'))
    server.closeAllConnections()
  } else if (!server.listening) {
    mode = value
    server.listen(port, () => process.send?.('ready'))
  } else {
    mode = value
    process.send?.('ready')
  }
})

const port = Number(process.argv[2] ?? 4318)
server.listen(port, () => process.send?.('ready'))
