import type { Peer } from 'crossws'
import type { AdminVenue, Comment, SocketMessage, VenueNotice } from 'shared'
import { logger } from './logger'

export type Channel = 'public' | 'participant' | 'presenter' | 'admin'
interface Connection {
  expiresAt?: number
  timer?: ReturnType<typeof setTimeout>
  refresh?: () => Promise<number | undefined>
}

const channels: Record<Channel, Map<Peer, Connection>> = {
  public: new Map(),
  participant: new Map(),
  presenter: new Map(),
  admin: new Map(),
}

export function detach(channel: Channel, peer: Peer) {
  const connection = channels[channel].get(peer)
  if (!connection) return
  clearTimeout(connection.timer)
  channels[channel].delete(peer)
  logger.info({ event: 'ws.closed', channel, peerId: peer.id }, '接続を解除しました')
}

function disconnect(channel: Channel, peer: Peer, code = 4003) {
  detach(channel, peer)
  peer.close(code)
}

function endEntry(channel: 'participant' | 'presenter', peer: Peer, notice: VenueNotice) {
  // 通知を受信できなかった場合でも終了と再認証を区別できるようにする。
  try {
    peer.send(JSON.stringify(notice))
  } catch {
    logger.warn({ event: 'ws.notice_failed', channel, peerId: peer.id }, '退出通知を送信できませんでした')
  }
  disconnect(channel, peer, notice.type === 'venue.closed' ? 4004 : 4003)
}

function expire(channel: Channel, peer: Peer) {
  if (channel === 'participant' || channel === 'presenter') {
    endEntry(channel, peer, { type: 'venue.reauth', reason: 'session.expired' })
  } else {
    disconnect(channel, peer)
  }
}

async function checkExpiry(channel: Channel, peer: Peer, connection: Connection) {
  if (connection.refresh) {
    // 管理者は HTTP 経由で期限が延長されている場合がある。
    const expiresAt = await connection.refresh().catch(() => undefined)
    if (channels[channel].get(peer) !== connection) return
    connection.expiresAt = expiresAt
  }
  if (!connection.expiresAt || connection.expiresAt <= Date.now()) {
    expire(channel, peer)
    return
  }
  scheduleExpiry(channel, peer, connection)
}

function scheduleExpiry(channel: Channel, peer: Peer, connection: Connection) {
  clearTimeout(connection.timer)
  if (!connection.expiresAt) return
  const delay = Math.min(connection.expiresAt - Date.now(), 2_147_483_647)
  connection.timer = setTimeout(() => void checkExpiry(channel, peer, connection), delay)
}

export function recheckAdmins() {
  return Promise.all([...channels.admin].map(([peer, connection]) => checkExpiry('admin', peer, connection)))
}

export function attach(channel: Channel, peer: Peer, connection: Connection) {
  if (channel === 'presenter') {
    for (const [holder, entry] of channels.presenter) {
      // 退出直後は close 通知が次の入室より遅れることがある。
      if ((holder.websocket.readyState ?? 1) >= 2) detach(channel, holder)
      else if (entry.expiresAt && entry.expiresAt <= Date.now()) expire(channel, holder)
      else {
        logger.warn({ event: 'ws.rejected', peerId: peer.id, holderId: holder.id }, '登壇枠は使用中です')
        peer.close(4001, 'Player occupied')
        return
      }
    }
  }
  channels[channel].set(peer, connection)
  scheduleExpiry(channel, peer, connection)
  logger.info({ event: 'ws.accepted', channel, peerId: peer.id }, '接続を受け付けました')
}

export function sendToPeer(channel: Channel, peer: Peer, message: SocketMessage) {
  const connection = channels[channel].get(peer)
  if (!connection) return
  if (connection.expiresAt && connection.expiresAt <= Date.now()) {
    expire(channel, peer)
    return
  }
  try {
    peer.send(JSON.stringify(message))
  } catch {
    disconnect(channel, peer, 1011)
  }
}

export function broadcastComment(comment: Comment) {
  for (const channel of ['participant', 'presenter'] as const) {
    for (const peer of channels[channel].keys()) {
      sendToPeer(channel, peer, { type: 'comment.created', comment })
    }
  }
}

export function broadcastVenueState({ isOpen, pinEnabled }: AdminVenue) {
  for (const channel of ['public', 'admin'] as const) {
    for (const peer of channels[channel].keys()) {
      sendToPeer(channel, peer, { type: 'venue.updated', isOpen, pinEnabled })
    }
  }
}

export function revokeVenueSockets(notice: VenueNotice) {
  for (const channel of ['participant', 'presenter'] as const) {
    for (const peer of channels[channel].keys()) endEntry(channel, peer, notice)
  }
}

export function closeSockets() {
  for (const channel of Object.keys(channels) as Channel[]) {
    for (const peer of channels[channel].keys()) disconnect(channel, peer, 1001)
  }
}
