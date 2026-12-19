import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { Comment } from 'shared'

function parseMessage(data: unknown): Comment | { type: 'player.accepted' } | undefined {
  if (typeof data !== 'string') return
  try {
    const comment = JSON.parse(data)
    if (comment?.type === 'player.accepted') return { type: 'player.accepted' }
    if (
      typeof comment?.id === 'string' &&
      typeof comment.text === 'string' &&
      typeof comment.createdAt === 'string'
    ) return comment
  } catch {
    // JSON 形式でないメッセージは読み飛ばす。
  }
}

export function useCommentSocket(onComment: (comment: Comment) => void) {
  const status = ref('接続中')
  const admitted = ref(false)
  let socket: WebSocket | undefined
  let retryTimer: number | undefined

  function retry() {
    status.value = '再接続中'
    retryTimer = window.setTimeout(connect, 3000)
  }

  function connect() {
    retryTimer = undefined
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    try {
      socket = new WebSocket(`${protocol}//${location.host}/ws`)
    } catch {
      retry()
      return
    }

    socket.onmessage = (event) => {
      const message = parseMessage(event.data)
      if (!message) return
      if ('type' in message && message.type === 'player.accepted') {
        admitted.value = true
        status.value = '接続済み'
      } else if (admitted.value && 'id' in message) {
        onComment(message)
      }
    }
    socket.onclose = (event) => {
      socket = undefined
      if (event.code === 4001) {
        admitted.value = false
        status.value = '入室不可'
        return
      }
      retry()
    }
  }

  function disconnect() {
    admitted.value = false
    window.clearTimeout(retryTimer)
    retryTimer = undefined
    if (!socket) return
    socket.onopen = null
    socket.onmessage = null
    socket.onclose = null
    socket.close()
    socket = undefined
  }

  function restore(event: PageTransitionEvent) {
    if (event.persisted) {
      status.value = '接続中'
      connect()
    }
  }

  onMounted(() => {
    window.addEventListener('pagehide', disconnect)
    window.addEventListener('pageshow', restore)
    connect()
  })
  onBeforeUnmount(() => {
    window.removeEventListener('pagehide', disconnect)
    window.removeEventListener('pageshow', restore)
    disconnect()
  })

  return { status, admitted }
}
