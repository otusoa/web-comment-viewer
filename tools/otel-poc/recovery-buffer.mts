import { Worker } from 'node:worker_threads'

export const limits = { records: 2048, bytes: 32 * 1024 ** 2, ageMs: 60_000 }
const batchSize = 32
const maxBatchBytes = 512 * 1024
export type CollectorConnection = 'unknown' | 'reachable' | 'unreachable' | 'rejected' | 'worker_stopped'

// 本番ロガーからの入力を想定した投影。任意の本文・属性・例外は渡さない。
export function safeLog(input: Record<string, unknown>) {
  const event = input.event === 'poc.redaction' ? input.event : 'poc.unclassified'
  return { event, msg: event }
}

export function recoveryBuffer(endpoint: string, report: (state: { connection: CollectorConnection }) => void) {
  const worker = new Worker(new URL('./recovery-export.mts', import.meta.url), { workerData: endpoint })
  const storage = Buffer.allocUnsafeSlow(limits.bytes)
  const queue: { offset: number, length: number, expiresAt: number }[] = []
  let writeOffset = 0
  let bytes = 0
  let active = 0
  let accepting = true
  let stopped = false
  let timer: NodeJS.Timeout | undefined
  let stopping: Promise<number> | undefined
  let retryDelay = 250
  let connection: CollectorConnection = 'unknown'
  const counts = { sent: 0, droppedFull: 0, droppedExpired: 0, droppedRejected: 0, droppedStopped: 0, failed: 0, workerExits: 0, peakBytes: 0, peakRecords: 0 }

  function state() {
    return { ...counts, records: queue.length, bytes, limits, connection }
  }

  function remove(count: number) {
    for (const entry of queue.splice(0, count)) bytes -= entry.length
    if (!queue.length) writeOffset = 0
  }

  function pump() {
    clearTimeout(timer)
    timer = undefined
    if (active || stopped) return
    const now = performance.now()
    let expired = 0
    while (expired < queue.length && queue[expired].expiresAt <= now) expired++
    counts.droppedExpired += expired
    remove(expired)
    const first = queue[0]
    if (!first) return
    const lengths: number[] = []
    let batchBytes = 0
    for (const entry of queue.slice(0, batchSize)) {
      if (batchBytes + entry.length > maxBatchBytes) break
      lengths.push(entry.length)
      batchBytes += entry.length
    }
    active = lengths.length
    const data = new ArrayBuffer(batchBytes)
    const batch = Buffer.from(data)
    const contiguous = Math.min(batchBytes, storage.length - first.offset)
    storage.copy(batch, 0, first.offset, first.offset + contiguous)
    storage.copy(batch, contiguous, 0, batchBytes - contiguous)
    worker.postMessage({
      data, lengths,
      timeoutMs: Math.max(1, Math.min(1500, Math.floor(first.expiresAt - now))),
    }, [data])
  }

  function schedule(delay: number) {
    timer = setTimeout(pump, delay)
  }

  worker.on('message', (result: 'ok' | 'retry' | 'reject') => {
    if (stopped) return
    const previous = connection
    if (result === 'ok') {
      counts.sent += active
      remove(active)
      retryDelay = 250
      connection = 'reachable'
    } else {
      counts.failed += active
      connection = result === 'reject' ? 'rejected' : 'unreachable'
      if (result === 'reject') {
        counts.droppedRejected += active
        remove(active)
        retryDelay = 250
      }
    }
    active = 0
    if (previous !== connection) report(state())
    if (result === 'retry' && queue.length) {
      schedule(Math.min(retryDelay, Math.max(0, queue[0].expiresAt - performance.now())))
      retryDelay = Math.min(2000, retryDelay * 2)
    } else pump()
  })

  function markStopped() {
    stopped = true
    clearTimeout(timer)
    counts.droppedStopped += queue.length
    remove(queue.length)
    active = 0
  }

  worker.on('error', () => {})
  worker.on('exit', () => {
    if (stopped) return
    counts.workerExits++
    connection = 'worker_stopped'
    markStopped()
    report(state())
  })

  return {
    add(record: object) {
      if (stopped || !accepting) {
        counts.droppedStopped++
        return
      }
      if (queue.length >= limits.records) {
        counts.droppedFull++
        return
      }
      const serialized = JSON.stringify(record)
      const length = Buffer.byteLength(serialized)
      if (length > limits.bytes - bytes || length > maxBatchBytes) {
        counts.droppedFull++
        return
      }
      const contiguous = Math.min(length, storage.length - writeOffset)
      if (contiguous === length) storage.write(serialized, writeOffset, length)
      else {
        const wrapped = Buffer.from(serialized)
        wrapped.copy(storage, writeOffset, 0, contiguous)
        wrapped.copy(storage, 0, contiguous)
      }
      queue.push({ offset: writeOffset, length, expiresAt: performance.now() + limits.ageMs })
      writeOffset = (writeOffset + length) % storage.length
      bytes += length
      counts.peakBytes = Math.max(counts.peakBytes, bytes)
      counts.peakRecords = Math.max(counts.peakRecords, queue.length)
      if (!active && !timer) schedule(0)
    },
    state,
    failWorker: () => worker.postMessage('test-failure'),
    async shutdown() {
      accepting = false
      const deadline = performance.now() + 1000
      while (!stopped && queue.length && performance.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, Math.min(10, deadline - performance.now())))
      }
      markStopped()
      stopping ??= worker.terminate()
      await stopping
      return state()
    },
  }
}
