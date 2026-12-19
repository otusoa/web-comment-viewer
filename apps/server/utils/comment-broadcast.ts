import type { Comment } from 'shared'

export const commentSubscribers = new Set<{ send(message: string): void }>()

export function broadcastComment(comment: Comment): void {
  const message = JSON.stringify(comment)
  for (const peer of commentSubscribers) {
    try {
      peer.send(message)
    } catch (error) {
      // 送信に失敗した接続を外し、ほかの接続への配信を続ける。
      commentSubscribers.delete(peer)
      console.error('コメントの送信に失敗しました', error)
    }
  }
}
