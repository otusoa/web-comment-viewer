import type { Peer } from 'crossws'
import type { AdminStats, AdminVenue, Comment, OperatorRole, SocketMessage, VenueNotice } from 'shared'
import { logger } from './logger'
import { presenterDisconnected, presenterStatus, recheckReservation, resetPresenter, takePresenterForKick } from './presenter-slot'
import { commentCount } from './comment-store'
import { statsChanged } from './stats-events'

export type Channel = 'public' | 'participant' | 'presenter' | 'admin' | 'operator' | 'cohost'
interface Connection {
  userId?: string
  sessionId?: string
  hostId?: string
  expiresAt?: number
  timer?: ReturnType<typeof setTimeout>
  refresh?: () => Promise<number | undefined>
}

const channels: Record<Channel, Map<Peer, Connection>> = {
  public: new Map(),
  participant: new Map(),
  presenter: new Map(),
  operator: new Map(),
  admin: new Map(),
  cohost: new Map(),
}

export function detach(channel: Channel, peer: Peer, normal = false) {
  const connection = channels[channel].get(peer)
  if (!connection) return
  clearTimeout(connection.timer)
  channels[channel].delete(peer)
  statsChanged()
  if (channel === 'presenter') presenterDisconnected(peer, normal)
  logger.info({ event: 'ws.closed', channel, peerId: peer.id }, '接続を解除しました')
}

function disconnect(channel: Channel, peer: Peer, code = 4003) {
  detach(channel, peer, code !== 1011)
  peer.close(code)
}

export function disconnectReplacedPresenter(peer: Peer) {
  disconnect('presenter', peer, 4007)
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
  if (channel === 'cohost') logger.info({ event: 'cohost.expired' }, '共同ホストの接続期限が切れました')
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

export function revokeCoHosts(id?: string) {
  recheckReservation()
  for (const channel of ['participant', 'presenter'] as const) {
    for (const [peer, c] of channels[channel]) if (c.hostId && (!id || id === c.hostId)) expire(channel, peer)
  }
  for (const [peer, connection] of channels.cohost) {
    if (!id || connection.hostId === id) disconnect('cohost', peer)
  }
}

export function recheckAdmins() {
  recheckReservation()
  return Promise.all((['admin', 'operator', 'participant', 'presenter'] as const).flatMap(channel =>
    [...channels[channel]].filter(([, c]) => c.userId || channel === 'admin' || channel === 'operator')
      .map(([peer, c]) => checkExpiry(channel, peer, c))))
}

type SessionScope =
  | { type: 'all' }
  | { type: 'others'; keep: string }
  | { type: 'single'; id: string }

export function disconnectSessions(userId: string, scope: SessionScope) {
  recheckReservation()
  for (const channel of ['admin', 'operator', 'participant', 'presenter'] as const) {
    for (const [peer, c] of channels[channel]) {
      if (c.userId !== userId) continue
      if (scope.type === 'others' && c.sessionId === scope.keep) continue
      if (scope.type === 'single' && c.sessionId !== scope.id) continue
      expire(channel, peer)
    }
  }
}

export function attach(channel: Channel, peer: Peer, connection: Connection) {
  channels[channel].set(peer, connection)
  statsChanged()
  scheduleExpiry(channel, peer, connection)
  logger.info({ event: 'ws.accepted', channel, peerId: peer.id }, '接続を受け付けました')
}

export function sendToPeer(channel: Channel, peer: Peer, message: SocketMessage) {
  const connection = channels[channel].get(peer)
  if (!connection) return
  if (connection.expiresAt && connection.expiresAt <= Date.now()) {
    void checkExpiry(channel, peer, connection)
    return
  }
  try {
    peer.send(JSON.stringify(message))
  } catch {
    disconnect(channel, peer, 1011)
  }
}

export function broadcastComment(comment: Comment) {
  // 参加者の接続は開催終了と再認証の通知に使い、弾幕は登壇者だけに送る。
  for (const peer of channels.presenter.keys()) {
    sendToPeer('presenter', peer, { type: 'comment.created', comment })
  }
}

export function broadcastCommentsClear() {
  for (const peer of channels.presenter.keys()) sendToPeer('presenter', peer, { type: 'comments.cleared' })
}

export function venueStateMessage({ isOpen, pinEnabled, commentsPaused }: AdminVenue): SocketMessage {
  return { type: 'venue.updated', isOpen, pinEnabled, commentsPaused }
}

export function broadcastVenueState(venue: AdminVenue) {
  const message = venueStateMessage(venue)
  for (const channel of ['public', 'participant', 'presenter', 'admin', 'operator', 'cohost'] as const) {
    for (const peer of channels[channel].keys()) {
      sendToPeer(channel, peer, message)
    }
  }
}

type StatsSettings = { venue: AdminVenue; coHostExpiresAt: string | null }

export function getAdminStats({ venue, coHostExpiresAt }: StatsSettings, role: AdminStats['role']): AdminStats {
  const now = Date.now()
  const connections = {
    public: channels.public.size,
    participant: channels.participant.size,
    presenter: channels.presenter.size,
    admin: channels.admin.size,
    operator: channels.operator.size,
    cohost: channels.cohost.size,
  }
  return {
    role,
    ...(role !== 'cohost' && { coHostExpiresAt }),
    observedAt: new Date(now).toISOString(),
    venue,
    connections: { ...connections, total: Object.values(connections).reduce((sum, count) => sum + count, 0) },
    presenter: presenterStatus(now),
    commentCount: commentCount(),
  }
}

export function broadcastAdminStats(settings: () => StatsSettings) {
  if (!channels.admin.size && !channels.operator.size && !channels.cohost.size) return
  const snapshot = settings()
  for (const role of ['admin', 'operator', 'cohost'] as const) {
    if (!channels[role].size) continue
    const stats = getAdminStats(snapshot, role)
    for (const peer of channels[role].keys()) sendToPeer(role, peer, { type: 'admin.stats', stats })
  }
}

export function revokeVenueSockets(notice: VenueNotice) {
  resetPresenter()
  for (const channel of ['participant', 'presenter'] as const) {
    for (const peer of channels[channel].keys()) endEntry(channel, peer, notice)
  }
}

// player.join 前で接続Mapに未登録の登壇者Peer。クローズ・タイマー情報は持たない。
const pendingPresenters = new Set<Peer>()
const closingPeers: Peer[] = []

// srvx・Nitroの5秒タイムアウトより前に残存ソケットを切断し、DBクローズまで完了させる。
export const socketCloseGraceMs = 3_000
let socketCloseTimer: ReturnType<typeof setTimeout> | undefined

export function trackPendingPresenter(peer: Peer) {
  // closeSockets開始後にupgradeが完了した接続も1001と強制切断の対象にする。
  if (socketCloseTimer) {
    closingPeers.push(peer)
    peer.close(1001)
    return
  }
  pendingPresenters.add(peer)
}

export function untrackPendingPresenter(peer: Peer) {
  pendingPresenters.delete(peer)
}

export function closeSockets() {
  // 複数回呼ばれても1001送信や強制切断の予約が重複しないようにする。
  if (socketCloseTimer) return
  resetPresenter()
  for (const peer of pendingPresenters) {
    closingPeers.push(peer)
    peer.close(1001)
  }
  pendingPresenters.clear()
  for (const channel of Object.keys(channels) as Channel[]) {
    for (const peer of channels[channel].keys()) {
      closingPeers.push(peer)
      disconnect(channel, peer, 1001)
    }
  }
  if (!closingPeers.length) return
  socketCloseTimer = setTimeout(() => {
    socketCloseTimer = undefined
    const targets = closingPeers.splice(0)
    for (const peer of targets) {
      // WebSocket.CLOSED (3) 以外はClose応答が返っていないため、公開APIのterminateで強制切断する。
      if (peer.websocket?.readyState === 3) continue
      try {
        peer.terminate()
      } catch {
        logger.warn({ event: 'ws.terminate_failed', peerId: peer.id }, '接続の強制切断に失敗しました')
        continue
      }
      logger.warn({ event: 'ws.force_closed', peerId: peer.id }, '応答しない接続を強制切断しました')
    }
  }, socketCloseGraceMs)
  // 正常終了した場合にタイマーがプロセス終了を引き止めないようにする。
  socketCloseTimer.unref?.()
}

export function kickPresenter(requestId?: string, actor?: { actorId?: string; actorRole: OperatorRole }) {
  const target = takePresenterForKick()
  if (!target) return false
  if (target.peer) {
    sendToPeer('presenter', target.peer, { type: 'player.kicked' })
    disconnect('presenter', target.peer, 4005)
  }
  logger.info({ event: 'player.kicked', reconnecting: !target.peer, requestId, ...actor }, '登壇者を強制退室させました')
  return true
}
