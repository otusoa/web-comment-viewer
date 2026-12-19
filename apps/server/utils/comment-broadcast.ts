import type { Comment } from 'shared'
import { logger } from './logger'

interface Subscriber {
  readonly id: string
  readonly websocket: Partial<Pick<WebSocket, 'readyState' | 'CLOSING' | 'CLOSED'>>
  send(message: string): void
}

// 接続ごとに入室時刻を保持し、入室拒否時に経過時間を記録する。
export const commentSubscribers = new Map<Subscriber, number>()

export function broadcastComment(comment: Comment): void {
  const message = JSON.stringify(comment)
  for (const peer of commentSubscribers.keys()) {
    try {
      peer.send(message)
    } catch (error) {
      // 送信に失敗した接続を外し、ほかの接続への配信を続ける。
      const released = commentSubscribers.delete(peer)
      logger.error({
        event: 'ws.send_error',
        peerId: peer.id,
        released,
        subscribers: commentSubscribers.size,
        err: error,
      }, 'コメントの送信に失敗しました')
    }
  }
}
