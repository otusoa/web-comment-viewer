import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { logger } from '../apps/server/utils/logger'
import { claimSlot, presenterStatus, resetPresenter } from '../apps/server/utils/presenter-slot'
import { attach, closeSockets, detach, getAdminStats, socketCloseGraceMs, trackPendingPresenter, untrackPendingPresenter } from '../apps/server/utils/socket-channels'

type Peer = Parameters<typeof attach>[1]
type AdminVenue = Parameters<typeof getAdminStats>[0]['venue']

function peer() {
  const state = { readyState: 1 }
  return {
    id: crypto.randomUUID(),
    state,
    send: vi.fn(),
    close: vi.fn(() => { state.readyState = 2 }),
    terminate: vi.fn(() => { state.readyState = 3 }),
    websocket: state,
  }
}

function stats() {
  return getAdminStats({ venue: {} as AdminVenue, coHostExpiresAt: null }, 'admin').connections
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.runAllTimers()
  resetPresenter()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

test('Close応答を返す接続は1001で切断され、期限後もterminateされない', () => {
  const p = peer()
  attach('participant', p as unknown as Peer, { expiresAt: Date.now() + 60_000 })
  closeSockets()
  expect(p.close).toHaveBeenCalledWith(1001)
  expect(stats().participant).toBe(0)

  // 通常のcloseイベント到着と同じ後始末（二重detachも安全）
  p.state.readyState = 3
  detach('participant', p as unknown as Peer, true)
  detach('participant', p as unknown as Peer, true)
  vi.advanceTimersByTime(socketCloseGraceMs + 1000)
  expect(p.terminate).not.toHaveBeenCalled()
})

test('Close応答を返さない接続だけを期限後にterminateし、冪等に動作する', () => {
  const normal = peer()
  const stuck = peer()
  attach('participant', normal as unknown as Peer, {})
  attach('participant', stuck as unknown as Peer, {})
  closeSockets()
  closeSockets()
  expect(normal.close).toHaveBeenCalledTimes(1)
  expect(stuck.close).toHaveBeenCalledTimes(1)
  expect(stats().participant).toBe(0)

  normal.state.readyState = 3
  vi.advanceTimersByTime(socketCloseGraceMs - 1)
  expect(stuck.terminate).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(stuck.terminate).toHaveBeenCalledTimes(1)
  expect(normal.terminate).not.toHaveBeenCalled()

  closeSockets()
  vi.runAllTimers()
  expect(stuck.terminate).toHaveBeenCalledTimes(1)
})

test('強制切断に失敗した接続は失敗ログだけを出し、次の接続を処理する', () => {
  const failed = peer()
  const stuck = peer()
  failed.terminate.mockImplementation(() => { throw new Error('強制切断に失敗') })
  const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
  attach('participant', failed as unknown as Peer, {})
  attach('participant', stuck as unknown as Peer, {})

  closeSockets()
  vi.advanceTimersByTime(socketCloseGraceMs)

  expect(warn.mock.calls.map(([fields]) => fields)).toEqual([
    { event: 'ws.terminate_failed', peerId: failed.id },
    { event: 'ws.force_closed', peerId: stuck.id },
  ])
  expect(stuck.terminate).toHaveBeenCalledOnce()
})

test('登壇者が応答しない場合も登壇枠とタイマーを解放して強制切断する', () => {
  const p = peer()
  claimSlot(p as unknown as Peer, 'session', Date.now() + 60_000)
  attach('presenter', p as unknown as Peer, { timer: setTimeout(() => {}, 60_000), expiresAt: Date.now() + 60_000 })
  closeSockets()
  expect(presenterStatus(Date.now()).state).toBe('vacant')
  expect(stats().presenter).toBe(0)
  vi.advanceTimersByTime(socketCloseGraceMs)
  expect(p.terminate).toHaveBeenCalledTimes(1)
})

test('player.join前の未登録Peerも1001送信と期限後の強制切断に含め、close後は対象外にする', () => {
  const stuck = peer()
  trackPendingPresenter(stuck as unknown as Peer)
  // 通常のcloseフックで解除されたPeerは強制切断しない
  const closed = peer()
  trackPendingPresenter(closed as unknown as Peer)
  closed.state.readyState = 3
  untrackPendingPresenter(closed as unknown as Peer)

  closeSockets()
  expect(stuck.close).toHaveBeenCalledWith(1001)
  expect(closed.close).not.toHaveBeenCalled()
  expect(stats().presenter).toBe(0)

  // shutdown開始後（強制切断タイマー発火前）にopenした接続も即座に1001送信し、同じ期限の対象に加える
  const late = peer()
  trackPendingPresenter(late as unknown as Peer)
  expect(late.close).toHaveBeenCalledWith(1001)

  vi.advanceTimersByTime(socketCloseGraceMs)
  expect(stuck.terminate).toHaveBeenCalledTimes(1)
  expect(closed.terminate).not.toHaveBeenCalled()
  expect(late.terminate).toHaveBeenCalledTimes(1)
})
