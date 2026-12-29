import { projectLog, rejectionLevels } from './log-policy.ts'

type RecordData = ReturnType<typeof projectLog>
type Bucket = { deadline: number, count: number, record: RecordData, level: number }
const windowMs = 60_000

// 入力や個別IDは保持せず、通常64分類と固定6枠だけをプロセスメモリに置く。
export function createRejectionLogs(emit: (record: RecordData, level: number) => void) {
  const normal = new Map<string, Bucket>()
  const overflow = new Map<string, Bucket | undefined>(Object.keys(rejectionLevels).map(event => [event, undefined]))
  let timer: ReturnType<typeof setTimeout> | undefined
  let generation = 0
  let stopped = false

  function output(record: RecordData, level: number) {
    try { emit(projectLog(record), level) } catch { /* ログ障害を呼び出し元へ波及させない。 */ }
  }

  function expire(now: number) {
    const expired: Bucket[] = []
    for (const [key, bucket] of normal) {
      if (bucket.deadline <= now) { normal.delete(key); expired.push(bucket) }
    }
    for (const [event, bucket] of overflow) {
      if (bucket && bucket.deadline <= now) { overflow.set(event, undefined); expired.push(bucket) }
    }
    return expired
  }

  function summaries(expired: Bucket[]) {
    for (const bucket of expired) {
      if (bucket.count > 0) output({ ...bucket.record, aggregated: true, count: bucket.count, windowSeconds: 60 }, bucket.level)
    }
  }

  function schedule() {
    if (timer) clearTimeout(timer)
    timer = undefined
    const current = ++generation
    if (stopped) return
    let next = Infinity
    for (const bucket of normal.values()) next = Math.min(next, bucket.deadline)
    for (const bucket of overflow.values()) if (bucket) next = Math.min(next, bucket.deadline)
    if (!Number.isFinite(next)) return
    timer = setTimeout(() => {
      try {
        if (stopped || current !== generation) return
        const expired = expire(performance.now())
        schedule()
        summaries(expired)
      } catch { /* タイマーからもログ障害を外へ出さない。 */ }
    }, Math.max(0, next - performance.now()))
    timer.unref?.()
  }

  return {
    record(input: unknown, level: number) {
      try {
        const record = projectLog(input)
        const event = String(record.event)
        if (!Object.hasOwn(rejectionLevels, event) || rejectionLevels[event as keyof typeof rejectionLevels] !== level) return
        if (stopped) {
          // 集約停止後も、ドレイン中のリクエストが作った拒否記録はstdoutへ直接出す。
          output(record, level)
          return
        }
        const now = performance.now()
        const expired = expire(now)
        const key = JSON.stringify([event, record.operation ?? null, record.reason ?? null, record.transport ?? null])
        let bucket = normal.get(key)
        let first = false
        if (!bucket && normal.size < 64) {
          const classification: RecordData = { event }
          for (const field of ['operation', 'reason', 'transport']) if (record[field] !== undefined) classification[field] = record[field]
          bucket = { deadline: now + windowMs, count: 0, record: classification, level }
          normal.set(key, bucket)
          first = true
        } else if (!bucket) {
          bucket = overflow.get(event)
          if (!bucket) {
            bucket = { deadline: now + windowMs, count: 0, record: { event, overflow: true }, level }
            overflow.set(event, bucket)
            first = true
          }
        }
        if (!first) bucket.count = Math.min(Number.MAX_SAFE_INTEGER, bucket.count + 1)
        // 新枠を確定してから出力し、再入や旧タイマーが新枠を消さないようにする。
        schedule()
        summaries(expired)
        if (first) output(record, level)
      } catch { /* 集約処理全体をアプリケーションから分離する。 */ }
    },
    stop() {
      stopped = true
      ++generation
      try { if (timer) clearTimeout(timer) } catch { /* 終了時のタイマー障害も本体へ波及させない。 */ }
      timer = undefined
      normal.clear()
      for (const event of overflow.keys()) overflow.set(event, undefined)
    },
  }
}
