import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  claimSlot, presenterDisconnected, presenterStatus, resetPresenter, takePresenterForKick,
} from '../apps/server/utils/presenter-slot'

function peer() {
  return { send: vi.fn(), close: vi.fn() } as unknown as Parameters<typeof claimSlot>[0]
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  resetPresenter()
  vi.useRealTimers()
})

test('切断から30秒で予約を解放し、古い復帰要求を拒否する', () => {
  const first = peer()
  const expiresAt = Date.now() + 60000
  const token = claimSlot(first, 'a', expiresAt)
  presenterDisconnected(first, false)
  vi.advanceTimersByTime(29999)
  expect(presenterStatus(Date.now()).state).toBe('reconnecting')
  vi.advanceTimersByTime(1)
  expect(presenterStatus(Date.now()).state).toBe('vacant')
  const late = peer()
  claimSlot(late, 'a', expiresAt, token)
  expect(late.close).toHaveBeenCalledWith(4006, 'Resume expired')
  expect(claimSlot(peer(), 'b', expiresAt)).toBeTruthy()
})

test('期限直前に復帰した登壇者は元のタイマーで退室しない', () => {
  const first = peer()
  const expiresAt = Date.now() + 60000
  const token = claimSlot(first, 'a', expiresAt)
  presenterDisconnected(first, false)
  vi.advanceTimersByTime(29999)
  expect(claimSlot(peer(), 'a', expiresAt, token)).toBe(token)
  vi.advanceTimersByTime(1)
  expect(presenterStatus(Date.now()).state).toBe('connected')
})

test('復帰猶予中でも入場期限で枠を解放する', () => {
  const first = peer()
  claimSlot(first, 'a', Date.now() + 5000)
  presenterDisconnected(first, false)
  vi.advanceTimersByTime(5000)
  expect(presenterStatus(Date.now()).state).toBe('vacant')
})

test('切断中の強制退室を復帰時に通知する', () => {
  const first = peer()
  const expiresAt = Date.now() + 60000
  const token = claimSlot(first, 'a', expiresAt)
  presenterDisconnected(first, false)
  takePresenterForKick()
  const returning = peer()
  claimSlot(returning, 'a', expiresAt, token)
  expect(returning.send).toHaveBeenCalledWith(JSON.stringify({ type: 'player.kicked' }))
  expect(returning.close).toHaveBeenCalledWith(4005)
})
