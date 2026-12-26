import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { VenueStatus } from 'shared'

export function useVenueStatus() {
  const status = ref<VenueStatus>()
  const reconnecting = ref(false)
  let socket: WebSocket | undefined
  let retry: number | undefined
  let controller: AbortController | undefined

  async function refresh() {
    controller?.abort()
    const request = new AbortController()
    controller = request
    try {
      const response = await fetch('/api/venue/status', { signal: request.signal, cache: 'no-store' })
      if (!response.ok) throw new Error()
      const data: VenueStatus = await response.json()
      if (!request.signal.aborted) status.value = data
    } catch {
      if (!request.signal.aborted && reconnecting.value) status.value = undefined
    }
  }

  function connect() {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    socket = new WebSocket(`${protocol}//${location.host}/ws/public`)
    socket.onmessage = event => {
      const data = JSON.parse(event.data)
      if (data?.type !== 'venue.updated') return
      // 遅れて届いた HTTP 応答で最新の配信内容を上書きしない。
      controller?.abort()
      reconnecting.value = false
      status.value = { isOpen: data.isOpen, pinEnabled: data.pinEnabled, commentsPaused: data.commentsPaused }
    }
    socket.onclose = () => {
      if (!reconnecting.value) status.value = undefined
      reconnecting.value = true
      void refresh()
      retry = window.setTimeout(connect, 3000)
    }
  }

  function start() {
    void refresh()
    connect()
  }

  function stop() {
    controller?.abort()
    window.clearTimeout(retry)
    if (socket) {
      socket.onmessage = null
      socket.onclose = null
      socket.close()
      socket = undefined
    }
    status.value = undefined
  }

  function restore(event: PageTransitionEvent) {
    if (event.persisted) start()
  }

  onMounted(() => {
    window.addEventListener('pagehide', stop)
    window.addEventListener('pageshow', restore)
    start()
  })
  onBeforeUnmount(() => {
    window.removeEventListener('pagehide', stop)
    window.removeEventListener('pageshow', restore)
    stop()
  })
  return { status, reconnecting }
}
