import type { LogRecordProcessor, ReadableLogRecord } from '@opentelemetry/sdk-logs'
import { createOtlpWorker } from './otlp-worker.ts'

const limits = { records: 2048, bytes: 2 * 1024 ** 2, ageMs: 60_000 }
const timeoutMillis = 1500
const shutdownBudgetMillis = 1000

export function createBoundedLogs(report: (reason: string, totals: Record<string, number | boolean>) => void, headersFromFile?: string) {
  const configuredBatchSize = Number(process.env.CPLT_OTLP_BATCH_SIZE)
  const batchSize = Number.isInteger(configuredBatchSize) && configuredBatchSize >= 32 && configuredBatchSize <= 256
    ? configuredBatchSize
    : 256
  // 投影済みの SDK レコードだけを保持し、固定の大容量バッファを事前確保しない。
  const queue: { record: ReadableLogRecord, bytes: number, expires: number }[] = []
  let bytes = 0
  let active = 0
  let closed = false
  let stopped = false
  let timer: NodeJS.Timeout | undefined
  let activeDeadline: NodeJS.Timeout | undefined
  let backoff = 250
  let nextSendAt = 0
  let shutdownDeadline = Infinity
  let shutdownTimedOut = false
  let drain: Promise<void> | undefined
  let stopping: Promise<void> | undefined
  const totals = { exporterSucceeded: 0, full: 0, expired: 0, stopped: 0, failures: 0, workerExits: 0, peakRecords: 0, peakBytes: 0 }
  let connection = 'unknown'

  function snapshot() {
    return { ...totals, records: queue.length, bytes, maxRecords: limits.records, maxBytes: limits.bytes, shutdownTimedOut }
  }

  function discard(count: number) {
    for (const item of queue.splice(0, count)) bytes -= item.bytes
  }

  function changeConnection(next: string) {
    if (connection === next) return
    connection = next
    report(next, snapshot())
  }

  const worker = createOtlpWorker({
    timeoutMillis,
    headersFromFile,
    onUnexpectedExit() {
      totals.workerExits++
      stopQueue()
      changeConnection('worker_stopped')
    },
  })

  function stopQueue() {
    if (stopped) return
    stopped = true
    clearTimeout(timer)
    clearTimeout(activeDeadline)
    totals.stopped += queue.length
    discard(queue.length)
    active = 0
  }

  function schedule(delay: number) {
    clearTimeout(timer)
    timer = setTimeout(pump, delay)
    timer.unref()
  }

  function pump() {
    clearTimeout(timer)
    timer = undefined
    if (stopped || active) return
    const now = performance.now()
    if (now >= shutdownDeadline) return
    let expired = 0
    while (expired < queue.length && queue[expired].expires - now < timeoutMillis) expired++
    totals.expired += expired
    discard(expired)
    if (!queue.length) return
    if (nextSendAt > now) {
      schedule(Math.min(nextSendAt, queue[0].expires - timeoutMillis + 1) - now)
      return
    }
    const batch = queue.slice(0, batchSize)
    active = batch.length
    // Workerから結果が戻らない場合も、送信中の先頭レコードの保持期限で打ち切る。
    activeDeadline = setTimeout(() => {
      totals.expired += active
      discard(active)
      void stop().catch(() => {})
      changeConnection('worker_timeout')
    }, batch[0].expires - now)
    activeDeadline.unref()
    worker.exporter.export(batch.map(item => item.record), ({ code }) => {
      if (stopped || performance.now() >= shutdownDeadline) return
      clearTimeout(activeDeadline)
      // 再試行は公式Exporterが担当し、最終結果が返ったバッチは再投入しない。
      const completed = active
      discard(completed)
      active = 0
      if (code === 0) {
        // SDKの成功には部分成功も含まれ、Collectorの全件受理数は分からない。
        totals.exporterSucceeded += completed
        backoff = 250
        nextSendAt = 0
      } else {
        totals.failures += completed
        nextSendAt = performance.now() + backoff
        backoff = Math.min(2_000, backoff * 2)
      }
      changeConnection(code === 0 ? 'reachable' : 'export_failed')
      pump()
    })
  }

  async function flush(deadline: number) {
    pump()
    while (!stopped && queue.length) {
      const remaining = deadline - performance.now()
      if (remaining <= 0) break
      await new Promise(resolve => setTimeout(resolve, Math.min(10, remaining)))
    }
  }

  function stop() {
    stopQueue()
    return stopping ??= worker.stop()
  }

  const processor: LogRecordProcessor = {
    onEmit(record) {
      if (closed) return
      if (stopped) {
        totals.stopped++
        return
      }
      if (queue.length >= limits.records) {
        totals.full++
        return
      }
      // 件数とは別に本文・属性の UTF-8 長とメタデータの余裕を計上する。
      const size = 256 + Buffer.byteLength(JSON.stringify([record.body, record.attributes]))
      if (bytes + size > limits.bytes) {
        totals.full++
        return
      }
      bytes += size
      queue.push({ record, bytes: size, expires: performance.now() + limits.ageMs })
      totals.peakBytes = Math.max(totals.peakBytes, bytes)
      totals.peakRecords = Math.max(totals.peakRecords, queue.length)
      if (!active && !timer) schedule(10)
    },
    forceFlush() {
      const deadline = performance.now() + shutdownBudgetMillis
      return flush(deadline).then(() => {
        // 期限までに完了しなかった場合だけ失敗を通知する。best-effortのshutdownは変更しない。
        if (!stopped && queue.length > 0) throw new Error('flush deadline exceeded')
      })
    },
    shutdown() {
      if (drain) return drain
      closed = true
      // 受付停止から送信打ち切りまで、キュー側で1つの期限を管理する。
      shutdownDeadline = performance.now() + shutdownBudgetMillis
      return drain = flush(shutdownDeadline).finally(() => {
        shutdownTimedOut = !stopped && queue.length > 0 && performance.now() >= shutdownDeadline
        return stop()
      })
    },
  }

  function canEmit() {
    if (closed) return false
    if (stopped) {
      totals.stopped++
      return false
    }
    if (queue.length >= limits.records) {
      totals.full++
      return false
    }
    return true
  }

  return { processor, stop, snapshot, canEmit }
}
