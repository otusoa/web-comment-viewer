import { onBeforeUnmount, onMounted } from 'vue'
import type { SocketMessage, VenueSessionStatus } from 'shared'

export function useParticipantSocket(reauth: () => void, closed: () => void) {
  let socket: WebSocket | undefined
  let timer: number | undefined

  function stop() {
    window.clearTimeout(timer)
    socket?.close()
    socket = undefined
  }

  function connect() {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const current = new WebSocket(`${protocol}//${location.host}/ws/participant`)
    socket = current
    current.onmessage = event => {
      if (socket !== current) return
      const message: SocketMessage = JSON.parse(event.data)
      if (message.type === 'venue.closed') closed()
      if (message.type === 'venue.reauth') reauth()
    }
    current.onclose = async event => {
      if (socket !== current) return
      if (event.code === 4004) return closed()
      if (event.code === 4003) return reauth()
      timer = window.setTimeout(connect, 3000)
      // 通信断の間に開催が終了した場合や、握手で拒否された場合も再判定する。
      const state: VenueSessionStatus | null = await fetch('/api/venue/session', {
        cache: 'no-store', signal: AbortSignal.timeout(2500),
      }).then(r => r.ok ? r.json() : null).catch(() => null)
      if (socket !== current || !state) return
      if (!state.isOpen) closed()
      else if (!state.admitted) reauth()
    }
  }

  function restore(event: PageTransitionEvent) {
    if (event.persisted) reauth()
  }
  onMounted(() => {
    window.addEventListener('pagehide', stop)
    window.addEventListener('pageshow', restore)
    connect()
  })
  onBeforeUnmount(() => {
    window.removeEventListener('pagehide', stop)
    window.removeEventListener('pageshow', restore)
    stop()
  })
}
