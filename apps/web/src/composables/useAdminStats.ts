import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { AdminStats, SocketMessage } from 'shared'

export function useAdminStats(initial: AdminStats, expired: () => void) {
  const stats = ref(initial)
  const connection = ref('接続中')
  const error = ref('')
  const busy = ref(false)
  const controller = new AbortController()
  let socket: WebSocket | undefined
  let retry: number | undefined

  function receive(data: AdminStats) {
    if (data.identity && data.identity.id !== initial.identity?.id) return expired()
    if (data.role !== initial.role) return expired()
    if (data.venue.revision < stats.value.venue.revision) return
    if (data.observedAt < stats.value.observedAt) return
    stats.value = { ...data, identity: data.identity ?? stats.value.identity }
  }

  async function request<T>(path: string, body?: object): Promise<T> {
    const response = await fetch('/api/admin/' + path, {
      method: body ? path === 'venue' || path === 'comments' ? 'PATCH' : 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: JSON.stringify(body),
      signal: controller.signal,
      cache: 'no-store',
    })
    if (response.status === 401) expired()
    if (response.status === 422) throw new Error('現在のパスワードを確認してください。')
    if (response.status === 400) throw new Error('入力内容を確認してください。')
    if (response.status === 409) throw new Error('状態が変わりました。「状態」タブで更新してください。')
    if (!response.ok) throw new Error('管理操作に失敗しました。もう一度お試しください。')
    return response.json()
  }

  async function refresh() {
    receive(await request<AdminStats>('stats'))
  }

  async function run(action: () => Promise<void>) {
    if (busy.value) return
    busy.value = true
    error.value = ''
    try {
      await action()
    } catch (cause) {
      error.value = cause instanceof Error && cause.name === 'Error'
        ? cause.message : '通信に失敗しました。接続を確認してください。'
    } finally {
      busy.value = false
    }
  }

  function connect() {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    socket = new WebSocket(`${protocol}//${location.host}/ws/admin`)
    socket.onopen = () => {
      void refresh().catch(() => {})
    }
    socket.onmessage = event => {
      const message: SocketMessage = JSON.parse(event.data)
      if (message.type === 'admin.stats') {
        receive(message.stats)
        connection.value = '接続済み'
      }
    }
    socket.onclose = event => {
      if (controller.signal.aborted) return
      if (event.code === 4003) return expired()
      connection.value = '再接続中'
      retry = window.setTimeout(connect, 3000)
      // 接続状態は「状態」タブに表示し、HTTP でもセッション失効を確認する。
      void refresh().catch(() => {})
    }
  }

  onMounted(connect)
  onBeforeUnmount(() => {
    controller.abort()
    window.clearTimeout(retry)
    socket?.close()
  })
  return { stats, connection, error, busy, request, refresh, run }
}
