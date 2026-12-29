import { Worker } from 'node:worker_threads'

// テスト用の preload に限り、最初の OTLP バッチを受けた Worker を強制終了する。
const postMessage = Worker.prototype.postMessage
Worker.prototype.postMessage = function (message, transfer) {
  const result = postMessage.call(this, message, transfer)
  if (message?.id === 0 && Array.isArray(message.records)) void this.terminate()
  return result
}
