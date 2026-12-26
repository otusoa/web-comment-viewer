import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

export type UserRole = 'admin' | 'operator' | 'cohost' | 'guest' | 'conflict' | 'loading'

const role = ref<UserRole>('loading')
let initialized = false

async function fetchUserRole(signal?: AbortSignal) {
  try {
    const response = await fetch('/api/admin/stats', { signal, cache: 'no-store' })
    if (response.status === 401) {
      role.value = 'guest'
      return
    }
    if (response.status === 409) {
      role.value = 'conflict'
      return
    }
    if (!response.ok) {
      role.value = 'guest'
      return
    }
    const data = await response.json() as { role?: 'admin' | 'operator' | 'cohost' }
    role.value = data.role === 'admin' || data.role === 'operator' || data.role === 'cohost' ? data.role : 'guest'
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') return
    role.value = 'guest'
  }
}

export function useUserRole() {
  const route = useRoute()

  if (!initialized) {
    initialized = true
    watch(
      () => route.path,
      (_path, _prev, onCleanup) => {
        const controller = new AbortController()
        onCleanup(() => controller.abort())
        void fetchUserRole(controller.signal)
      },
      { immediate: true },
    )
  }

  const roleLabel = computed(() => {
    switch (role.value) {
      case 'admin':
        return '管理者'
      case 'operator':
        return '運営者'
      case 'cohost':
        return '共同ホスト'
      case 'conflict':
        return '認証重複'
      case 'loading':
        return '確認中…'
      default:
        return '一般'
    }
  })

  return {
    role,
    roleLabel,
    refreshRole: () => fetchUserRole(),
  }
}
