import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { SocketMessage, VenueSessionStatus, VenueStatus } from 'shared'

export function useParticipantSocket(reauth: () => void, closed: () => void) {
  const status = ref<VenueStatus>()
  let socket: WebSocket | undefined
  let timer: number | undefined

  function stop() {
    window.clearTimeout(timer)
    socket?.close()
    socket = undefined
    status.value = undefined
  }

  function finish(notify: () => void) {
    stop()
    notify()
  }

  function connect() {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const current = new WebSocket(`${protocol}//${location.host}/ws/participant`)
    socket = current
    current.onmessage = event => {
      if (socket !== current) return
      const message: SocketMessage = JSON.parse(event.data)
      if (message.type === 'venue.closed') finish(closed)
      if (message.type === 'venue.reauth') finish(reauth)
      if (message.type === 'venue.updated') status.value = message
    }
    current.onclose = async event => {
      if (socket !== current) return
      status.value = undefined
      if (event.code === 4004) return finish(closed)
      if (event.code === 4003) return finish(reauth)
      timer = window.setTimeout(connect, 3000)
      // 通信断の間に開催が終了した場合や、握手で拒否された場合も再判定する。
      const state: VenueSessionStatus | null = await fetch('/api/venue/session', {
        cache: 'no-store', signal: AbortSignal.timeout(2500),
      }).then(r => r.ok ? r.json() : null).catch(() => null)
      if (socket !== current || !state) return
      if (!state.isOpen) finish(closed)
      else if (!state.admitted) finish(reauth)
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
  return { status }
}
