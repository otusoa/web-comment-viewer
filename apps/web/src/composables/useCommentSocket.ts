import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { Comment, VenueNotice } from 'shared'

function parseMessage(data: unknown): Comment | { type: 'player.accepted' | VenueNotice['type'] } | undefined {
  if (typeof data !== 'string') return
  try {
    const message = JSON.parse(data)
    if (message?.type === 'player.accepted') return { type: 'player.accepted' }
    if (message?.type === 'venue.closed' || message?.type === 'venue.reauth') return { type: message.type }
    if (message?.type !== 'comment.created') return
    const comment = message.comment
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
      socket = new WebSocket(`${protocol}//${location.host}/ws/presenter`)
    } catch {
      retry()
      return
    }

    socket.onmessage = (event) => {
      const message = parseMessage(event.data)
      if (!message) return
      if ('id' in message) {
        if (admitted.value) onComment(message)
      } else if (message.type === 'player.accepted') {
        admitted.value = true
        status.value = '接続済み'
      } else {
        disconnect()
        status.value = message.type === 'venue.closed' ? '開催終了' : '再入場が必要'
      }
    }
    socket.onclose = async (event) => {
      socket = undefined
      if (event.code === 4001 || event.code === 4003 || event.code === 4004) {
        admitted.value = false
        status.value = event.code === 4001 ? '入室不可' : event.code === 4004 ? '開催終了' : '再入場が必要'
        return
      }
      // ブラウザからは握手時の認可拒否と通信障害を区別できない。
      if (event.code === 1006) {
        const version = generation
        const state = await fetch('/api/venue/session').then(r => r.ok ? r.json() : null).catch(() => null)
        if (generation !== version) return
        if (state?.admitted === false) {
          admitted.value = false
          status.value = state.isOpen ? '入場が必要' : '開催終了'
          return
        }
      }
      retry()
    }
  }

  let generation = 0
  function disconnect() {
    generation++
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
