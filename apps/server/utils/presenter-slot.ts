import { randomBytes } from 'node:crypto'
import type { Peer } from 'crossws'
import type { PresenterStatus } from 'shared'
import { statsChanged } from './stats-events'

const graceMs = 30_000
interface Slot {
  sessionId: string
  token: string
  joinedAt: number
  expiresAt: number
  refresh?: () => number | undefined
  peer?: Peer
  deadline?: number
  timer?: ReturnType<typeof setTimeout>
}

let slot: Slot | undefined
// オフライン中の強制退室を次の復帰要求で通知する。期限後も古いトークンでは入室できない。
const kicked = new Map<string, ReturnType<typeof setTimeout>>()

function releaseSlot() {
  if (!slot) return
  clearTimeout(slot?.timer)
  slot = undefined
  statsChanged()
}

export function presenterStatus(now: number): PresenterStatus {
  const current = currentSlot()
  if (!current) return { state: 'vacant' }
  const joinedAt = new Date(current.joinedAt).toISOString()
  const elapsedSeconds = Math.max(0, Math.floor((now - current.joinedAt) / 1000))
  if (current.deadline !== undefined) {
    return { state: 'reconnecting', joinedAt, elapsedSeconds, reconnectUntil: new Date(current.deadline).toISOString() }
  }
  return { state: 'connected', joinedAt, elapsedSeconds }
}

export function recheckReservation() {
  if (!slot?.refresh) return
  const expiry = slot.refresh()
  if (!expiry) return releaseSlot()
  slot.expiresAt = expiry
}

function currentSlot() {
  if (slot && Date.now() >= slot.expiresAt) recheckReservation()
  if (slot && Date.now() >= Math.min(slot.deadline ?? Infinity, slot.expiresAt)) releaseSlot()
  return slot
}

export function claimSlot(peer: Peer, sessionId: string, expiresAt: number, token?: string, nextToken?: string, refresh?: () => number | undefined) {
  const current = currentSlot()
  if (token) {
    if (!nextToken || token === nextToken || !current || current.sessionId !== sessionId ||
      (token !== current.token && nextToken !== current.token)) {
      if (kicked.has(token) || (nextToken && kicked.has(nextToken))) {
        peer.send(JSON.stringify({ type: 'player.kicked' }))
        peer.close(4005)
      } else {
        peer.close(4006, 'Resume expired')
      }
      return
    }
    const previousPeer = current.peer
    // 応答が届かなかった場合も、同じ次回トークンで引き継ぎを再試行できる。
    current.token = nextToken
    clearTimeout(current.timer)
    current.timer = undefined
    current.deadline = undefined
    current.peer = peer
    current.refresh = refresh
    current.expiresAt = expiresAt
    return { token: current.token, previousPeer }
  }
  if (current) {
    peer.close(4001, 'Player occupied')
    return
  }
  slot = {
    peer, sessionId, expiresAt, refresh, joinedAt: Date.now(),
    token: randomBytes(32).toString('base64url'),
  }
  return { token: slot.token }
}

export function presenterDisconnected(peer: Peer, normal: boolean) {
  const current = slot
  if (!current || current.peer !== peer) return
  if (normal) return releaseSlot()
  recheckReservation()
  if (!slot || current.expiresAt <= Date.now()) return releaseSlot()
  current.peer = undefined
  current.deadline = Math.min(Date.now() + graceMs, current.expiresAt)
  current.timer = setTimeout(() => {
    if (slot === current && !current.peer) releaseSlot()
  }, current.deadline - Date.now())
}

export function cancelReservation(sessionId: string, token: string, nextToken?: string) {
  const current = currentSlot()
  if (!current || current.peer || current.sessionId !== sessionId ||
    (current.token !== token && current.token !== nextToken)) return
  releaseSlot()
}

export function takePresenterForKick() {
  const current = currentSlot()
  if (!current) return null
  releaseSlot()
  const token = current.token
  kicked.set(token, setTimeout(() => kicked.delete(token), graceMs))
  return { peer: current.peer }
}

export function resetPresenter() {
  releaseSlot()
  for (const timer of kicked.values()) clearTimeout(timer)
  kicked.clear()
}
