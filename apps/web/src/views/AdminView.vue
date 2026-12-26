<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { AdminStats } from 'shared'
import AdminLogin from './AdminLogin.vue'
import XpButton from '../components/xp/XpButton.vue'
import AdminTabs from './AdminTabs.vue'
import XpWindow from '../components/xp/XpWindow.vue'
import { setUserRole } from '../composables/useUserRole'
import { useHead } from '@unhead/vue'

useHead({
  title: '発表場の管理画面',
})

const route = useRoute()
const router = useRouter()
const stats = ref<AdminStats>()
const loading = ref(true)
const error = ref('')
const signingOut = ref(false)
const saving = ref(false)
const conflict = ref(false)
const expired = ref(false)
const retry = ref(0)
let redirectTarget: string | undefined

// 管理 API で権限を確認するまで管理画面を表示しない。
watch([() => route.path, retry], async ([path], _, onCleanup) => {
  // 認証確認の結果に従って移動した直後は、同じ情報を再取得しない。
  if (path === redirectTarget) {
    redirectTarget = undefined
    loading.value = false
    return
  }
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  loading.value = true
  stats.value = undefined
  conflict.value = false
  error.value = ''
  try {
    const response = await fetch('/api/admin/stats', { signal: controller.signal, cache: 'no-store' })
    if (controller.signal.aborted) return
    if (response.status === 409) {
      setUserRole('conflict')
      conflict.value = true
      error.value = '管理者・運営者と共同ホストの認証が重複しています。共同ホストからログアウトしてください。'
      return
    }
    if (response.status !== 401 && !response.ok) {
      setUserRole('unverified')
      error.value = '運営者の認証状態を確認できませんでした。'
      return
    }
    const data: AdminStats | undefined = response.ok ? await response.json() : undefined
    if (controller.signal.aborted) return
    setUserRole(data?.role ?? 'guest')
    if (data) expired.value = false
    stats.value = data
    const target = data ? '/admin' : '/admin/login'
    if (path !== target) {
      redirectTarget = target
      await router.replace(target)
    }
  } catch {
    if (!controller.signal.aborted) {
      setUserRole('unverified')
      error.value = 'サーバーに接続できませんでした。'
    }
  } finally {
    if (!controller.signal.aborted) loading.value = false
  }
}, { immediate: true })

async function logout() {
  if (signingOut.value) return
  signingOut.value = true
  try {
    const host = conflict.value || stats.value?.role === 'cohost'
    const response = await fetch(host ? '/api/cohost/logout' : '/api/auth/sign-out', { method: 'POST' })
    if (!response.ok) throw new Error()
    expired.value = false
    retry.value++
  } catch {
    error.value = 'ログアウトできませんでした。もう一度お試しください。'
  } finally {
    signingOut.value = false
  }
}
</script>

<template>
  <main class="desktop">
    <XpWindow v-if="loading" title="発表場の管理">
      <p role="status">ログイン状態を確認しています…</p>
    </XpWindow>
    <XpWindow v-else-if="stats" class="admin-window" title="発表場のプロパティ" :closable="!saving && !signingOut"
      @close="router.push('/')">
      <AdminTabs :initial="stats" :signing-out="signingOut" @expired="expired = !signingOut; retry++" @busy="saving = $event" @logout="logout"
        @close="router.push('/')" />
      <p v-if="error" role="alert">{{ error }}</p>
    </XpWindow>
    <XpWindow v-else-if="error" title="発表場の管理" closable @close="router.replace('/')">
      <p role="alert">{{ error }}</p>
      <div class="window-actions">
        <XpButton v-if="conflict" :disabled="signingOut" @click="logout">共同ホストからログアウト</XpButton>
        <XpButton @click="retry++">再試行</XpButton>
      </div>
    </XpWindow>
    <AdminLogin v-else :expired="expired" />
  </main>
</template>

<style scoped lang="scss">
.admin-window {
  --xp-window-width: 36rem;
  min-inline-size: 0;
  --admin-window-height: 28rem;
  box-sizing: border-box;
  block-size: min(var(--admin-window-height), calc(100dvh - 2 * var(--xp-space)));
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
}

.admin-window :deep(.window-body) {
  min-inline-size: 0;
  display: flex;
  flex-direction: column;
  min-block-size: 0;
}

.admin-window :deep(.xp-tabs) {
  flex: 1;
  min-block-size: 0;
  display: flex;
  flex-direction: column;
}

.admin-window :deep([role="tablist"]),
.window-actions {
  flex-shrink: 0;
}

.admin-window :deep([role="tabpanel"]:not([hidden])) {
  flex: 1;
  min-block-size: 0;
  overflow: auto;
}
</style>
