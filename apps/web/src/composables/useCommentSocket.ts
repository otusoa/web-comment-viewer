import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { Comment, SocketMessage, VenueNotice } from 'shared'

const resumeKey = 'cp-lt.presenter'
type Accepted = Extract<SocketMessage, { type: 'player.accepted' }>
type VenueUpdate = Extract<SocketMessage, { type: 'venue.updated' }>
type Clear = Extract<SocketMessage, { type: 'comments.cleared' }>

function parseMessage(data: unknown): Comment | Accepted | VenueUpdate | Clear | { type: 'player.kicked' | VenueNotice['type'] } | undefined {
  if (typeof data !== 'string') return
  try {
    const message = JSON.parse(data)
    if (message?.type === 'player.accepted' && typeof message.token === 'string') return message
    if (message?.type === 'player.kicked') return { type: 'player.kicked' }
    if (message?.type === 'comments.cleared') return { type: 'comments.cleared' }
    if (message?.type === 'venue.updated' && typeof message.commentsPaused === 'boolean') return message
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

export function useCommentSocket(onComment: (comment: Comment) => void, clearComments: () => void) {
  const status = ref('接続中')
  const admitted = ref(false)
  const commentsPaused = ref<boolean>()
  let socket: WebSocket | undefined
  let retryTimer: number | undefined
  let nextToken: string | undefined

  function retry() {
    status.value = '再接続中'
    retryTimer = window.setTimeout(connect, 3000)
  }

  function connect() {
    generation++
    retryTimer = undefined
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    try {
      socket = new WebSocket(`${protocol}//${location.host}/ws/presenter`)
    } catch {
      retry()
      return
    }

    socket.onopen = () => {
      const token = sessionStorage.getItem(resumeKey) ?? undefined
      if (token && !nextToken) {
        const bytes = crypto.getRandomValues(new Uint8Array(32))
        nextToken = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
      }
      socket?.send(JSON.stringify({ type: 'player.join', token, nextToken }))
    }
    socket.onmessage = (event) => {
      const message = parseMessage(event.data)
      if (!message) return
      if ('id' in message) {
        if (admitted.value) onComment(message)
      } else if (message.type === 'player.accepted') {
        clearComments()
        sessionStorage.setItem(resumeKey, message.token)
        nextToken = undefined
        admitted.value = true
        commentsPaused.value = message.commentsPaused
        status.value = '接続済み'
      } else if (message.type === 'venue.updated') {
        commentsPaused.value = message.commentsPaused
      } else if (message.type === 'comments.cleared') {
        clearComments()
      } else {
        disconnect()
        status.value = message.type === 'player.kicked' ? '強制退室'
          : message.type === 'venue.closed' ? '開催終了' : '再入場が必要'
      }
    }
    socket.onclose = async (event) => {
      socket = undefined
      commentsPaused.value = undefined
      const terminal: Record<number, string> = {
        4001: '入室不可', 4003: '再入場が必要', 4004: '開催終了',
        4005: '強制退室', 4006: '復帰期限切れ', 4007: '別の接続に引き継がれました',
      }
      if (terminal[event.code]) {
        disconnect()
        status.value = terminal[event.code]
        return
      }
      // ブラウザからは握手時の認可拒否と通信障害を区別できない。
      if (event.code === 1006) {
        const version = generation
        retry()
        const state = await fetch('/api/venue/session', { signal: AbortSignal.timeout(2500) })
          .then(r => r.ok ? r.json() : null).catch(() => null)
        if (generation !== version) return
        if (state?.admitted === false) {
          disconnect()
          status.value = state.isOpen ? '入場が必要' : '開催終了'
        }
        return
      }
      retry()
    }
  }

  let generation = 0
  function disconnect() {
    generation++
    sessionStorage.removeItem(resumeKey)
    nextToken = undefined
    admitted.value = false
    commentsPaused.value = undefined
    window.clearTimeout(retryTimer)
    retryTimer = undefined
    if (!socket) return
    socket.onopen = null
    socket.onmessage = null
    socket.onclose = null
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'player.leave' }))
    socket.close(1000)
    socket = undefined
  }

  function leave() {
    // 再接続待ちに退出した場合も、通信可能なら猶予を待たずに枠を返す。
    const token = sessionStorage.getItem(resumeKey)
    if (admitted.value && token && socket?.readyState !== WebSocket.OPEN) {
      void fetch('/api/venue/presenter/leave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, nextToken }),
        keepalive: true,
      }).catch(() => {
        // オフラインのままならサーバー側の猶予満了で解放する。
      })
    }
    disconnect()
  }

  function restore(event: PageTransitionEvent) {
    if (event.persisted) {
      status.value = '接続中'
      connect()
    }
  }

  onMounted(() => {
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', restore)
    connect()
  })
  onBeforeUnmount(() => {
    window.removeEventListener('pagehide', leave)
    window.removeEventListener('pageshow', restore)
    leave()
  })

  return { status, admitted, commentsPaused }
}
