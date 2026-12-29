import { parentPort, workerData } from 'node:worker_threads'

const resource = { attributes: [{ key: 'service.name', value: { stringValue: 'cp-lt' } }] }

parentPort!.on('message', async (batch: 'test-failure' | { data: ArrayBuffer, lengths: number[], timeoutMs: number }) => {
  if (batch === 'test-failure') throw new Error('PoC Worker 異常終了')
  let result = 'retry'
  try {
    const records = Buffer.from(batch.data)
    let offset = 0
    const encoded = batch.lengths.map(length => {
      const record = records.toString('utf8', offset, offset + length)
      offset += length
      return record
    }).join(',')
    const body = '{"resourceLogs":[{"resource":' + JSON.stringify(resource) +
      ',"scopeLogs":[{"logRecords":[' + encoded + ']}]}]}'
    const response = await fetch(workerData, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      signal: AbortSignal.timeout(batch.timeoutMs),
    })
    if (response.ok) {
      const payload = await response.json()
      result = Number(payload.partialSuccess?.rejectedLogRecords ?? 0) ? 'reject' : 'ok'
    } else {
      await response.body?.cancel()
      result = [429, 502, 503, 504].includes(response.status) ? 'retry' : 'reject'
    }
  } catch {
    // 通信例外とタイムアウトは再試行可能として扱う。
  }
  parentPort!.postMessage(result)
})
