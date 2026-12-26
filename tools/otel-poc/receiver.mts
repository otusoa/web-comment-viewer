import { createServer } from 'node:http'

// 隔離したDockerネットワーク専用。本文や認証ヘッダーは出力しない。
createServer((req, res) => {
  req.resume()
  console.log('received', Date.now())
  if (process.argv[2] === 'timeout') return
  res.writeHead(Number(process.argv[2] ?? 200)).end()
}).listen(4318, '0.0.0.0')
