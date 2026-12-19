import { randomBytes } from 'node:crypto'
import type { Peer } from 'crossws'

const graceMs = 30_000
interface Slot {
  sessionId: string
  token: string
  joinedAt: number
  expiresAt: number
  peer?: Peer
  deadline?: number
  timer?: ReturnType<typeof setTimeout>
}

let slot: Slot | undefined
// オフライン中の強制退室を次の復帰要求で通知する。期限後も古いトークンでは入室できない。
const kicked = new Map<string, ReturnType<typeof setTimeout>>()

function releaseSlot() {
  clearTimeout(slot?.timer)
  slot = undefined
}

function currentSlot() {
  if (slot && Date.now() >= (slot.deadline ?? slot.expiresAt)) releaseSlot()
  return slot
}

export function claimSlot(peer: Peer, sessionId: string, expiresAt: number, token?: string) {
  const current = currentSlot()
  if (token) {
    if (!current || token !== current.token || current.sessionId !== sessionId) {
      if (kicked.has(token)) {
        peer.send(JSON.stringify({ type: 'player.kicked' }))
        peer.close(4005)
      } else {
        peer.close(4006, 'Resume expired')
      }
      return
    }
    if (current.peer) {
      peer.close(4001, 'Player occupied')
      return
    }
    clearTimeout(current.timer)
    current.deadline = undefined
    current.peer = peer
    return current.token
  }
  if (current) {
    peer.close(4001, 'Player occupied')
    return
  }
  slot = {
    peer, sessionId, expiresAt, joinedAt: Date.now(),
    token: randomBytes(32).toString('base64url'),
  }
  return slot.token
}

export function presenterDisconnected(peer: Peer, normal: boolean) {
  const current = slot
  if (!current || current.peer !== peer) return
  if (normal || current.expiresAt <= Date.now()) return releaseSlot()
  current.peer = undefined
  current.deadline = Math.min(Date.now() + graceMs, current.expiresAt)
  current.timer = setTimeout(() => {
    if (slot === current && !current.peer) releaseSlot()
  }, current.deadline - Date.now())
}

export function cancelReservation(sessionId: string, token: string) {
  const current = currentSlot()
  if (!current || current.peer || current.sessionId !== sessionId || current.token !== token) return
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
