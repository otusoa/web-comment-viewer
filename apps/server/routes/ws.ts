import { defineWebSocketHandler } from 'h3'
import { commentSubscribers } from '../utils/comment-broadcast'

export default defineWebSocketHandler({
  open(peer) {
    commentSubscribers.add(peer)
  },
  close(peer) {
    commentSubscribers.delete(peer)
  },
  error(peer) {
    commentSubscribers.delete(peer)
  },
})
