import { defineWebSocketHandler } from 'h3'
import { commentSubscribers } from '../utils/comment-broadcast'
import { logger } from '../utils/logger'

export default defineWebSocketHandler({
  open(peer) {
    for (const [holder, joinedAt] of commentSubscribers) {
      const { readyState, CLOSING, CLOSED } = holder.websocket
      const context = {
        peerId: peer.id,
        holderId: holder.id,
        holderState: readyState,
        holderAgeMs: Math.round(performance.now() - joinedAt),
        holderInCrossWS: [...peer.peers].some(client => client === holder),
      }

      // 退出直後は前の接続の close 通知よりも先に次の入室が届くことがある。
      if (readyState !== undefined && (readyState === CLOSING || readyState === CLOSED)) {
        commentSubscribers.delete(holder)
        logger.info({ event: 'ws.released_closing', ...context }, '切断中の接続から入室枠を解放しました')
        continue
      }

      logger.warn({ event: 'ws.rejected', code: 4001, ...context }, '発表場が使用中のため入室を拒否しました')
      peer.close(4001, 'Player occupied')
      return
    }
    peer.send(JSON.stringify({ type: 'player.accepted' }))
    commentSubscribers.set(peer, performance.now())
    logger.info({
      event: 'ws.accepted',
      peerId: peer.id,
      subscribers: commentSubscribers.size,
    }, '登壇者が入室しました')
  },
  close(peer, { code }) {
    const released = commentSubscribers.delete(peer)
    logger.info({
      event: 'ws.closed',
      peerId: peer.id,
      code,
      released,
      subscribers: commentSubscribers.size,
    }, 'WebSocket が切断されました')
  },
  error(peer, err) {
    const released = commentSubscribers.delete(peer)
    logger.error({
      event: 'ws.error',
      peerId: peer.id,
      released,
      subscribers: commentSubscribers.size,
      err,
    }, 'WebSocket でエラーが発生しました')
  },
})
