import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRejectionLogs } from '../utils/rejection-logs.ts'
import { rejectionLevels } from '../utils/log-policy.ts'

beforeEach(() => vi.useFakeTimers())
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })
const input = { event: 'authz.access.denied', operation: 'venue.update', reason: 'insufficient_permission', transport: 'http', actorId: 'admin', actorRole: 'admin' }

test('初回を即時出力し、60秒後に初回を除いた件数を出す', () => {
  const emit = vi.fn()
  const logs = createRejectionLogs(emit)
  logs.record(input, 40)
  expect(emit).toHaveBeenCalledTimes(1)
  expect(emit.mock.calls[0][0]).toMatchObject(input)
  logs.record({ ...input, actorId: 'other', channel: 'admin' }, 40)
  logs.record(input, 40)
  vi.advanceTimersByTime(59_999)
  expect(emit).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(1)
  expect(emit).toHaveBeenLastCalledWith({ event: input.event, operation: input.operation, reason: input.reason, transport: input.transport, aggregated: true, count: 2, windowSeconds: 60, msg: expect.any(String) }, 40)
  expect(vi.getTimerCount()).toBe(0)
  logs.record(input, 40)
  expect(emit).toHaveBeenCalledTimes(3)
  vi.advanceTimersByTime(60_000)
  expect(emit).toHaveBeenCalledTimes(3)
})

test('rate_limit.blockedの運用対象operationも同じ集約に乗る', () => {
  const emit = vi.fn()
  const logs = createRejectionLogs(emit)
  const blocked = { event: 'rate_limit.blocked', operation: 'comments.post', transport: 'http', requestId: '11111111-1111-4111-8111-111111111111' }
  for (const operation of ['cohost.login', 'venue.enter', 'comments.post']) {
    logs.record({ ...blocked, operation }, 40)
    logs.record({ ...blocked, operation }, 40)
  }
  // 資格情報拒否の補完（cohost.login）も既存のauth.login.rejected集約に乗る。
  logs.record({ event: 'auth.login.rejected', operation: 'cohost.login', reason: 'invalid_credential', transport: 'http', requestId: blocked.requestId }, 20)
  logs.record({ event: 'auth.login.rejected', operation: 'cohost.login', reason: 'invalid_credential', transport: 'http' }, 20)
  expect(emit).toHaveBeenCalledTimes(4)
  vi.advanceTimersByTime(60_000)
  const summaries = emit.mock.calls.slice(4)
  expect(summaries).toHaveLength(4)
  expect(summaries.map(([record]) => [record.event, record.operation])).toEqual([
    ['rate_limit.blocked', 'cohost.login'], ['rate_limit.blocked', 'venue.enter'], ['rate_limit.blocked', 'comments.post'],
    ['auth.login.rejected', 'cohost.login'],
  ])
  for (const [record] of summaries) expect(record).toEqual({ event: expect.any(String), operation: expect.any(String), reason: record.event === 'auth.login.rejected' ? 'invalid_credential' : undefined, transport: 'http', aggregated: true, count: 1, windowSeconds: 60, msg: expect.any(String) })
})

function fill(logs: ReturnType<typeof createRejectionLogs>) {
  const operations = ['operator.create', 'operator.suspend', 'operator.restore', 'operator.delete', 'invitation.issue', 'invitation.revoke', 'password_reset.issue', 'password_reset.revoke', 'password_reset.complete', 'venue.pin.view', 'cohost.pin.view', 'session.list', 'operator.list', 'account.password.update', 'account.name.update', 'session.revoke']
  for (const operation of operations) for (const reason of ['missing', 'untrusted']) for (const transport of ['http', 'websocket']) logs.record({ event: 'origin.rejected', operation, reason, transport }, 40)
}

test('通常64分類を上限とし、Overflowを固定6組に分離する', () => {
  const emit = vi.fn()
  const logs = createRejectionLogs(emit)
  fill(logs)
  expect(emit).toHaveBeenCalledTimes(64)
  for (const [event, level] of Object.entries(rejectionLevels)) {
    logs.record({ event, operation: 'connection.join', reason: 'missing', transport: 'websocket', requestId: '11111111-1111-4111-8111-111111111111' }, level)
    logs.record({ event, operation: 'login', reason: 'untrusted', transport: 'http', requestId: '22222222-2222-4222-8222-222222222222' }, level)
    logs.record({ event, operation: 'venue.enter' }, level)
  }
  expect(emit).toHaveBeenCalledTimes(70)
  expect(vi.getTimerCount()).toBe(1)
  for (let i = 0; i < 100; i++) {
    logs.record({ event: `unknown.${i}` }, 40)
    logs.record({ event: 'origin.rejected' }, 20)
  }
  vi.advanceTimersByTime(60_000)
  const summaries = emit.mock.calls.slice(70)
  expect(summaries).toHaveLength(6)
  expect(summaries.map(([record, level]) => [record.event, level])).toEqual(Object.entries(rejectionLevels))
  for (const [record] of summaries) expect(record).toEqual({ event: expect.any(String), aggregated: true, overflow: true, count: 2, windowSeconds: 60, msg: expect.any(String) })
  expect(vi.getTimerCount()).toBe(0)
  logs.record({ event: 'origin.rejected', operation: 'connection.join' }, 40)
  logs.record({ event: 'origin.rejected', operation: 'connection.join' }, 40)
  vi.advanceTimersByTime(60_000)
  expect(emit.mock.calls.at(-1)![0]).not.toHaveProperty('overflow')
})

test.each([false, true])('到着処理が先に期限を越えても旧タイマーが新枠を消去しない（Overflow=%s）', overflow => {
  const now = vi.spyOn(performance, 'now').mockReturnValue(0)
  const timer = vi.spyOn(globalThis, 'setTimeout')
  const emit = vi.fn()
  const logs = createRejectionLogs(emit)
  if (overflow) fill(logs)
  emit.mockClear()
  logs.record(input, 40)
  const oldCallback = timer.mock.calls.at(-1)![0] as () => void
  logs.record(input, 40)
  now.mockReturnValue(60_000)
  logs.record(input, 40)
  expect(emit).toHaveBeenCalledTimes(3)
  oldCallback()
  logs.record(input, 40)
  now.mockReturnValue(120_000)
  vi.advanceTimersByTime(60_000)
  expect(emit).toHaveBeenCalledTimes(4)
  expect(emit.mock.calls.at(-1)![0].count).toBe(1)
})

test('並行到着・出力からの再入でもカウンターを失わない', async () => {
  let reentered = false
  const emit = vi.fn((_record: Record<string, unknown>, _level: number) => {
    if (!reentered) { reentered = true; logs.record(input, 40) }
  })
  const logs = createRejectionLogs(emit)
  await Promise.all(Array.from({ length: 100 }, async () => logs.record(input, 40)))
  vi.advanceTimersByTime(60_000)
  expect(emit).toHaveBeenCalledTimes(2)
  expect(emit.mock.calls[1][0].count).toBe(100)
})

test('停止後も集約を経ずに拒否記録を直接出す', () => {
  const emit = vi.fn()
  const logs = createRejectionLogs(emit)
  logs.record(input, 40)
  logs.stop()
  emit.mockClear()
  logs.record(input, 40)
  logs.record({ event: 'unknown.denied' }, 40)
  logs.record(input, 20)
  expect(emit).toHaveBeenCalledTimes(1)
  expect(emit.mock.calls[0][0]).toMatchObject(input)
  expect(emit.mock.calls[0][0]).not.toHaveProperty('aggregated')
})

test('出力・時計・タイマーの例外を隔離し、停止と再作成で状態を破棄する', () => {
  const emit = vi.fn(() => { throw Error('secret') })
  const logs = createRejectionLogs(emit)
  expect(() => { logs.record(input, 40); logs.record(input, 40); vi.advanceTimersByTime(60_000) }).not.toThrow()
  expect(emit).toHaveBeenCalledTimes(2)
  const now = vi.spyOn(performance, 'now').mockImplementation(() => { throw Error('secret') })
  expect(() => logs.record(input, 40)).not.toThrow()
  now.mockRestore()
  const timer = vi.spyOn(globalThis, 'setTimeout').mockImplementationOnce(() => { throw Error('secret') })
  expect(() => logs.record(input, 40)).not.toThrow()
  timer.mockRestore()
  logs.stop()
  expect(vi.getTimerCount()).toBe(0)
  logs.record(input, 40)
  const fresh = vi.fn()
  createRejectionLogs(fresh).record(input, 40)
  expect(fresh).toHaveBeenCalledTimes(1)
})
