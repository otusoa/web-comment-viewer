// Phase 3-E検証用の模擬Grafana Cloud OTLP受信器
// CollectorからのOTLP/HTTP POSTを数えて標準出力に記録する。実データは保存しない
// MODE=503 を指定すると全要求を503で拒否する（下流障害の再現）
import http from 'node:http'

const mode = process.env.MODE ?? '200'
let count = 0
const server = http.createServer((req, res) => {
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    count += 1
    const bytes = chunks.reduce((n, c) => n + c.length, 0)
    console.log(
      JSON.stringify({
        event: 'mock.received',
        seq: count,
        method: req.method,
        path: req.url,
        bytes,
        auth: req.headers.authorization ? 'present' : 'absent',
      }),
    )
    if (mode === '503') {
      res.writeHead(503)
    } else {
      res.writeHead(200)
    }
    res.end()
  })
})
server.listen(4318, () => {
  console.log(JSON.stringify({ event: 'mock.listening', mode, port: 4318 }))
})
