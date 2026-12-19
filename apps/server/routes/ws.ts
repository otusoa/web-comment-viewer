import { defineWebSocketHandler } from 'h3'
import { commentSubscribers } from '../utils/comment-broadcast'

export default defineWebSocketHandler({
  open(peer) {
    if (commentSubscribers.size > 0) {
      peer.close(4001, 'Player occupied')
      return
    }
    commentSubscribers.add(peer)
  },
  close(peer) {
    commentSubscribers.delete(peer)
  },
  error(peer) {
    commentSubscribers.delete(peer)
  },
})
