<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { AdminStats } from 'shared'
import AdminLogin from './AdminLogin.vue'
import XpButton from '../components/xp/XpButton.vue'
import XpTabs from '../components/xp/XpTabs.vue'
import XpWindow from '../components/xp/XpWindow.vue'

const route = useRoute()
const router = useRouter()
const tabs = [{ id: 'general', label: '全般' }, { id: 'status', label: '状態' }]
const tab = ref('general')
const stats = ref<AdminStats>()
const loading = ref(true)
const error = ref('')
const signingOut = ref(false)
const retry = ref(0)
let redirectTarget: string | undefined
const presenterLabel = { vacant: '空室', connected: '入室中', reconnecting: '再接続待ち' }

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
  error.value = ''
  try {
    const response = await fetch('/api/admin/stats', { signal: controller.signal, cache: 'no-store' })
    if (response.status !== 401 && !response.ok) {
      error.value = '管理者の認証状態を確認できませんでした。'
      return
    }
    const data = response.ok ? await response.json() : undefined
    if (controller.signal.aborted) return
    stats.value = data
    const target = data ? '/admin' : '/admin/login'
    if (path !== target) {
      redirectTarget = target
      await router.replace(target)
    }
  } catch {
    if (!controller.signal.aborted) error.value = 'サーバーに接続できませんでした。'
  } finally {
    if (!controller.signal.aborted) loading.value = false
  }
}, { immediate: true })

async function logout() {
  if (signingOut.value) return
  signingOut.value = true
  try {
    const response = await fetch('/api/auth/sign-out', { method: 'POST' })
    if (!response.ok) throw new Error()
    await router.replace('/admin/login')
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
    <XpWindow v-else-if="stats" class="admin-window" title="発表場のプロパティ" closable @close="router.push('/')">
      <XpTabs v-model="tab" :tabs="tabs" label="発表場の管理">
        <template #general>
          <p>開催状態：{{ stats.venue.isOpen ? '開催中' : '開催停止中' }}</p>
          <p>PIN認証：{{ stats.venue.pinEnabled ? '有効' : '無効' }}</p>
        </template>
        <template #status>
          <p>登壇者：{{ presenterLabel[stats.presenter.state] }}</p>
          <p>接続数：{{ stats.connections.total }}</p>
          <p>コメント保持件数：{{ stats.commentCount }} 件</p>
        </template>
      </XpTabs>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="window-actions">
        <XpButton :disabled="signingOut" @click="logout">ログアウト</XpButton>
        <XpButton @click="router.push('/')">閉じる</XpButton>
      </div>
    </XpWindow>
    <XpWindow v-else-if="error" title="発表場の管理" closable @close="router.replace('/')">
      <p role="alert">{{ error }}</p>
      <div class="window-actions"><XpButton @click="retry++">再試行</XpButton></div>
    </XpWindow>
    <AdminLogin v-else />
  </main>
</template>

<style scoped lang="scss">
.admin-window {
  --admin-window-height: 28rem;
  box-sizing: border-box;
  block-size: min(var(--admin-window-height), calc(100dvh - 2 * var(--xp-space)));
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
}

.admin-window :deep(.window-body) {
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
