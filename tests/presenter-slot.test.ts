import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  cancelReservation, claimSlot, presenterDisconnected, presenterStatus, resetPresenter, takePresenterForKick,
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
  const token = claimSlot(first, 'a', expiresAt)?.token
  presenterDisconnected(first, false)
  vi.advanceTimersByTime(29999)
  expect(presenterStatus(Date.now()).state).toBe('reconnecting')
  vi.advanceTimersByTime(1)
  expect(presenterStatus(Date.now()).state).toBe('vacant')
  const late = peer()
  claimSlot(late, 'a', expiresAt, token, 'next')
  expect(late.close).toHaveBeenCalledWith(4006, 'Resume expired')
  expect(claimSlot(peer(), 'b', expiresAt)).toBeTruthy()
})

test('期限直前に復帰した登壇者は元のタイマーで退室しない', () => {
  const first = peer()
  const expiresAt = Date.now() + 60000
  const token = claimSlot(first, 'a', expiresAt)?.token
  presenterDisconnected(first, false)
  vi.advanceTimersByTime(29999)
  expect(claimSlot(peer(), 'a', expiresAt, token, 'next')?.token).toBe('next')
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
  const token = claimSlot(first, 'a', expiresAt)?.token
  presenterDisconnected(first, false)
  takePresenterForKick()
  const returning = peer()
  claimSlot(returning, 'a', expiresAt, token, 'next')
  expect(returning.send).toHaveBeenCalledWith(JSON.stringify({ type: 'player.kicked' }))
  expect(returning.close).toHaveBeenCalledWith(4005)
})

test('連続して引き継いでも古い接続の切断通知で登壇者枠を解放しない', () => {
  const first = peer()
  const second = peer()
  const third = peer()
  const joinedAt = Date.now()
  const expiresAt = joinedAt + 60000
  const token = claimSlot(first, 'a', expiresAt)?.token

  vi.advanceTimersByTime(1000)
  expect(claimSlot(second, 'a', expiresAt, token, 'second')).toEqual({ token: 'second', previousPeer: first })
  expect(claimSlot(third, 'a', expiresAt, 'second', 'third')).toEqual({ token: 'third', previousPeer: second })
  presenterDisconnected(first, true)
  presenterDisconnected(second, false)
  expect(presenterStatus(Date.now())).toEqual({
    state: 'connected', joinedAt: new Date(joinedAt).toISOString(), elapsedSeconds: 1,
  })
  expect(takePresenterForKick()).toEqual({ peer: third })
})

test('セッションIDや復帰トークンが異なる接続には登壇者枠を引き継がない', () => {
  const first = peer()
  const otherSession = peer()
  const wrongToken = peer()
  const expiresAt = Date.now() + 60000
  const token = claimSlot(first, 'a', expiresAt)?.token

  expect(claimSlot(otherSession, 'b', expiresAt, token, 'next')).toBeUndefined()
  expect(otherSession.close).toHaveBeenCalledWith(4006, 'Resume expired')
  expect(claimSlot(wrongToken, 'a', expiresAt, 'invalid', 'next')).toBeUndefined()
  expect(wrongToken.close).toHaveBeenCalledWith(4006, 'Resume expired')
  expect(takePresenterForKick()).toEqual({ peer: first })
})

test('引き継ぎの応答を受け取る前に退出しても本人の予約を解放できる', () => {
  const first = peer()
  const replacement = peer()
  const expiresAt = Date.now() + 60000
  const token = claimSlot(first, 'a', expiresAt)!.token
  claimSlot(replacement, 'a', expiresAt, token, 'next')
  presenterDisconnected(replacement, false)

  cancelReservation('a', token)
  expect(presenterStatus(Date.now()).state).toBe('reconnecting')
  cancelReservation('a', token, 'next')
  expect(presenterStatus(Date.now()).state).toBe('vacant')
})
