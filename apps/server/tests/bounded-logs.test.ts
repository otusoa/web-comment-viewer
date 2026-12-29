import type { LogRecordExporter, ReadableLogRecord } from '@opentelemetry/sdk-logs'
import { ROOT_CONTEXT } from '@opentelemetry/api'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createBoundedLogs } from '../utils/bounded-logs.ts'

type Callback = Parameters<LogRecordExporter['export']>[1]
const worker = vi.hoisted(() => ({
  send: vi.fn<(records: ReadableLogRecord[], done: Callback) => void>(),
  stop: vi.fn(async () => {}),
  unexpectedExit: () => {},
}))

vi.mock('../utils/otlp-worker.ts', () => ({
  createOtlpWorker(options: { onUnexpectedExit: () => void }) {
    worker.unexpectedExit = options.onUnexpectedExit
    return { exporter: { export: worker.send }, stop: worker.stop }
  },
}))

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  vi.stubEnv('CPLT_OTLP_BATCH_SIZE', undefined)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

function emit(buffer: ReturnType<typeof createBoundedLogs>, body: string) {
  buffer.processor.onEmit({ body, attributes: {} } as Parameters<typeof buffer.processor.onEmit>[0], ROOT_CONTEXT)
}

function complete(batch: number, code: 0 | 1) {
  worker.send.mock.calls[batch][1]({ code })
}

test('送信中の256件を含めて2,048件に制限し、満杯時は新着を落とす', async () => {
  const buffer = createBoundedLogs(vi.fn())
  for (let index = 0; index < 2048; index++) emit(buffer, String(index))
  await vi.advanceTimersByTimeAsync(10)
  expect(worker.send).toHaveBeenCalledTimes(1)
  expect(worker.send.mock.calls[0][0]).toHaveLength(256)
  expect(buffer.canEmit()).toBe(false)
  emit(buffer, '新着')
  expect(buffer.snapshot()).toMatchObject({ records: 2048, full: 2 })

  complete(0, 0)
  expect(worker.send).toHaveBeenCalledTimes(2)
  expect(worker.send.mock.calls[1][0][0].body).toBe('256')
  expect(buffer.snapshot()).toMatchObject({ records: 1792, exporterSucceeded: 256 })
  await buffer.stop()
})

test('送信中のレコードをバイト予算に含め、次のレコードだけを落とす', async () => {
  const buffer = createBoundedLogs(vi.fn())
  emit(buffer, 'a'.repeat(1_200_000))
  await vi.advanceTimersByTimeAsync(10)
  emit(buffer, 'b'.repeat(1_200_000))
  expect(buffer.snapshot()).toMatchObject({ records: 1, full: 1, maxBytes: 2 * 1024 * 1024 })
  complete(0, 0)
  expect(buffer.snapshot()).toMatchObject({ bytes: 0, records: 0, exporterSucceeded: 1 })
  await buffer.stop()
})

test('最終失敗したバッチを解放し、バックオフ後は次のバッチだけを送る', async () => {
  const buffer = createBoundedLogs(vi.fn())
  emit(buffer, '失敗')
  await vi.advanceTimersByTimeAsync(10)
  emit(buffer, '次のバッチ')
  complete(0, 1)
  expect(buffer.snapshot()).toMatchObject({ records: 1, failures: 1, exporterSucceeded: 0 })
  await vi.advanceTimersByTimeAsync(249)
  expect(worker.send).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1)
  expect(worker.send.mock.calls[1][0].map(record => record.body)).toEqual(['次のバッチ'])
  complete(1, 0)
  expect(buffer.snapshot()).toMatchObject({ records: 0, failures: 1, exporterSucceeded: 1 })
  await buffer.stop()
})

test('待機中に保持期限が過ぎたレコードを送らない', async () => {
  const buffer = createBoundedLogs(vi.fn())
  const now = vi.spyOn(performance, 'now').mockReturnValue(0)
  emit(buffer, '期限切れ')
  now.mockReturnValue(60_000)
  await vi.advanceTimersByTimeAsync(10)
  now.mockRestore()
  expect(worker.send).not.toHaveBeenCalled()
  expect(buffer.snapshot()).toMatchObject({ records: 0, expired: 1 })
  await buffer.stop()
})

test('送信結果が戻らなくても保持期限でWorkerとキューを停止する', async () => {
  const report = vi.fn()
  const buffer = createBoundedLogs(report)
  emit(buffer, '送信中')
  await vi.advanceTimersByTimeAsync(10)
  emit(buffer, '待機中')
  await vi.advanceTimersByTimeAsync(60_000)
  complete(0, 1)
  expect(worker.send).toHaveBeenCalledTimes(1)
  expect(buffer.snapshot()).toMatchObject({ records: 0, failures: 0, expired: 1, stopped: 1 })
  expect(report).toHaveBeenCalledWith('worker_timeout', expect.objectContaining({ expired: 1 }))
  await buffer.stop()
  expect(worker.stop).toHaveBeenCalledTimes(1)
})

test('Worker異常終了後に送信を停止し、キューと終了処理を一度だけ解放する', async () => {
  const report = vi.fn()
  const buffer = createBoundedLogs(report)
  emit(buffer, '送信中')
  await vi.advanceTimersByTimeAsync(10)
  emit(buffer, '待機中')
  worker.unexpectedExit()
  complete(0, 1)
  expect(buffer.canEmit()).toBe(false)
  expect(report).toHaveBeenCalledWith('worker_stopped', expect.objectContaining({ workerExits: 1 }))
  expect(buffer.snapshot()).toMatchObject({ stopped: 3, records: 0, bytes: 0, failures: 0 })
  const shutdown = buffer.processor.shutdown()
  expect(buffer.processor.shutdown()).toBe(shutdown)
  const stop = buffer.stop()
  expect(buffer.stop()).toBe(stop)
  await Promise.all([shutdown, stop])
  expect(worker.stop).toHaveBeenCalledTimes(1)
  expect(worker.send).toHaveBeenCalledTimes(1)
})

test('完了しない送信を終了予算の後で破棄し、遅延した結果を無視する', async () => {
  const buffer = createBoundedLogs(vi.fn())
  emit(buffer, '送信中')
  const stopping = buffer.processor.shutdown()
  expect(buffer.processor.shutdown()).toBe(stopping)
  expect(buffer.canEmit()).toBe(false)
  await vi.advanceTimersByTimeAsync(999)
  expect(worker.stop).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  await stopping
  complete(0, 0)
  expect(worker.stop).toHaveBeenCalledTimes(1)
  expect(buffer.snapshot()).toMatchObject({
    stopped: 1, exporterSucceeded: 0, records: 0, bytes: 0, shutdownTimedOut: true,
  })
})

test('待機分の配送完了後はWorkerの終了に時間がかかっても配送の期限超過にしない', async () => {
  worker.stop.mockImplementationOnce(() => new Promise(resolve => setTimeout(resolve, 1200)))
  const buffer = createBoundedLogs(vi.fn())
  emit(buffer, '送信中')
  const shutdown = buffer.processor.shutdown()
  await vi.advanceTimersByTimeAsync(100)
  complete(0, 0)
  // flushが完了を観測する最大10msと、模擬Workerの終了時間を進める。
  await vi.advanceTimersByTimeAsync(1210)
  await shutdown
  expect(worker.stop).toHaveBeenCalledTimes(1)
  expect(buffer.snapshot()).toMatchObject({
    stopped: 0, exporterSucceeded: 1, records: 0, bytes: 0, shutdownTimedOut: false,
  })
})

test('forceFlushは完了すれば成功し、期限を過ぎて残っていれば拒否する', async () => {
  const buffer = createBoundedLogs(vi.fn())
  emit(buffer, '送信中')
  await vi.advanceTimersByTimeAsync(10)
  complete(0, 0)
  await expect(buffer.processor.forceFlush()).resolves.toBeUndefined()
  expect(buffer.snapshot()).toMatchObject({ records: 0, exporterSucceeded: 1 })

  const now = vi.spyOn(performance, 'now')
  let elapsed = 0
  now.mockImplementation(() => elapsed)
  emit(buffer, '未送信')
  // 拒否の発生より先に期待値を取り付け、未ハンドル拒否を作らない。
  const flushing = expect(buffer.processor.forceFlush()).rejects.toThrow('flush deadline exceeded')
  elapsed = 1000
  await vi.advanceTimersByTimeAsync(10)
  await flushing
  now.mockRestore()
  complete(1, 0)
  expect(buffer.snapshot()).toMatchObject({ records: 0 })
  await buffer.stop()
})
