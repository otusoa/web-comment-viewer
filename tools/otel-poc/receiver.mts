import { createServer } from 'node:http'

// LogsData → ResourceLogs → ScopeLogs の繰り返しフィールドだけをたどる。
function fields(data: Buffer, field: number) {
  const matches: Buffer[] = []
  let offset = 0
  function readVarint() {
    let value = 0
    let multiplier = 1
    for (let byte = data[offset++]; byte !== undefined; byte = data[offset++]) {
      value += (byte & 0x7f) * multiplier
      if (byte < 128) return value
      multiplier *= 128
    }
    throw new Error('不完全なProtobuf値')
  }
  while (offset < data.length) {
    const tag = readVarint()
    switch (tag & 7) {
      case 0: readVarint(); break
      case 1: offset += 8; break
      case 2: {
        const size = readVarint()
        if (tag >>> 3 === field) matches.push(data.subarray(offset, offset + size))
        offset += size
        break
      }
      case 5: offset += 4; break
      default: throw new Error('未対応のProtobufワイヤ型')
    }
  }
  return matches
}

// 隔離したDockerネットワーク専用。本文や認証ヘッダーは出力しない。
createServer((req, res) => {
  const chunks: Buffer[] = []
  const mode = process.argv[2]
  req.on('data', chunk => chunks.push(chunk))
  req.on('end', () => {
    const records = fields(Buffer.concat(chunks), 1)
      .flatMap(resource => fields(resource, 2))
      .flatMap(scope => fields(scope, 2))
    const started = records.filter(record => record.includes('nitro.start')).length
    const closed = records.filter(record => record.includes('nitro.close')).length
    console.log('received', Date.now(), 'records', records.length, 'start', started, 'close', closed)
    if (process.argv[3] === 'load') {
      console.log('load', records.filter(record => record.includes('comments.cleared')).length)
    }
    res.once('close', () => console.log('response.close', Date.now(), 'finished', res.writableFinished))
    if (mode === 'timeout') return
    if (mode === 'retry') {
      res.writeHead(503, { 'Retry-After': '3' }).end()
      return
    }
    const reply = () => res.writeHead(mode === 'delay' ? 200 : Number(mode ?? 200)).end()
    if (mode === 'delay') setTimeout(reply, 350)
    else if (mode === 'pace') setTimeout(() => res.writeHead(200).end(), 10)
    else reply()
  })
}).listen(4318, '0.0.0.0')
