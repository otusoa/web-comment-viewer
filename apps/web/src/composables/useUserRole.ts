import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

export type UserRole = 'admin' | 'operator' | 'cohost' | 'guest' | 'conflict' | 'loading' | 'unverified'

const role = ref<UserRole>('loading')
let activeRequest: AbortController | undefined

export function setUserRole(next: UserRole) {
  activeRequest?.abort()
  role.value = next
}

async function refreshUserRole() {
  activeRequest?.abort()
  const controller = new AbortController()
  activeRequest = controller
  const { signal } = controller
  try {
    const response = await fetch('/api/admin/stats', { signal, cache: 'no-store' })
    if (signal.aborted) return
    if (response.status === 401) {
      role.value = 'guest'
      return
    }
    if (response.status === 409) {
      role.value = 'conflict'
      return
    }
    if (!response.ok) {
      role.value = 'unverified'
      return
    }
    const data = await response.json() as { role?: 'admin' | 'operator' | 'cohost' }
    if (signal.aborted) return
    role.value = data.role === 'admin' || data.role === 'operator' || data.role === 'cohost' ? data.role : 'guest'
  } catch {
    if (!signal.aborted) role.value = 'unverified'
  } finally {
    if (activeRequest === controller) activeRequest = undefined
  }
}

export function useUserRole() {
  const route = useRoute()

  function checkRole() {
    // 管理画面では AdminView の認証確認結果を使う。
    if (route.name === '/admin/' || route.name === '/admin/login') {
      activeRequest?.abort()
      return
    }
    void refreshUserRole()
  }

  function onReturn() {
    if (document.visibilityState === 'visible') checkRole()
  }

  watch(() => route.path, checkRole, { immediate: true })
  onMounted(() => {
    document.addEventListener('visibilitychange', onReturn)
    window.addEventListener('focus', onReturn)
  })
  onUnmounted(() => {
    document.removeEventListener('visibilitychange', onReturn)
    window.removeEventListener('focus', onReturn)
  })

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
      case 'unverified':
        return 'エラー！'
      default:
        return '一般'
    }
  })

  return {
    role,
    roleLabel,
  }
}
