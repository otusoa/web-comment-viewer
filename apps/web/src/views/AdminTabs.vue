<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { AdminPin, AdminStats } from 'shared'
import XpButton from '../components/xp/XpButton.vue'
import XpConfirmDialog from '../components/xp/XpConfirmDialog.vue'
import XpGroupBox from '../components/xp/XpGroupBox.vue'
import XpTabs from '../components/xp/XpTabs.vue'
import { useAdminStats } from '../composables/useAdminStats'

declare const __APP_VERSION__: string
const version = __APP_VERSION__
const props = defineProps<{ initial: AdminStats }>()
const emit = defineEmits<{ expired: [] }>()
const { stats, connection, error, busy, request, refresh, run } =
  useAdminStats(props.initial, () => emit('expired'))
const tabs = [
  { id: 'general', label: '全般' },
  { id: 'security', label: 'セキュリティ' },
  { id: 'status', label: '状態' },
  { id: 'about', label: 'バージョン情報' },
]
const tab = ref('general')
const venue = computed(() => stats.value.venue)
const presenter = computed(() => stats.value.presenter)
const labels = { vacant: '空室', connected: '入室中', reconnecting: '再接続待ち' }
const pin = ref('')
const feedback = ref('')
const actions = {
  open: ['開催開始', '発表場を開き、新しいPINを発行します。'],
  close: ['開催終了', '全員が退出し、PINとコメント履歴が削除されます。'],
  enable: ['PIN認証を有効にする', '開催中の場合、参加者と登壇者は再入場が必要です。'],
  disable: ['PIN認証を無効にする', 'PINを入力せずに入場できるようになります。'],
  regenerate: ['PINを再生成', '現在のPINは使えなくなり、参加者と登壇者は再入場が必要です。'],
  kick: ['強制退室', '登壇枠を解放します。本人は再び入室できます。'],
}
const pending = ref<keyof typeof actions>()
const now = ref(Date.now())
let receivedAt = Date.now()
const timer = window.setInterval(() => { now.value = Date.now() }, 1000)
onBeforeUnmount(() => window.clearInterval(timer))
watch(stats, () => { receivedAt = now.value = Date.now() })
const elapsed = computed(() => {
  if (presenter.value.state === 'vacant') return ''
  const seconds = presenter.value.elapsedSeconds + Math.floor((now.value - receivedAt) / 1000)
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, '0')).join(':')
})
const localTime = (date: string) => new Date(date).toLocaleString('ja-JP')

watch(() => presenter.value.state === 'vacant' ? null : presenter.value.joinedAt, () => {
  if (pending.value === 'kick') pending.value = undefined
})
watch([tab, () => venue.value.revision], () => {
  pin.value = ''
  feedback.value = ''
  pending.value = undefined
})

async function confirmAction() {
  const action = pending.value
  pending.value = undefined
  if (!action) return
  await run(async () => {
    const { revision } = venue.value
    if (action === 'kick') await request('presenter/kick', {})
    else if (action === 'regenerate') await request('pin/regenerate', { revision })
    else if (action === 'open' || action === 'close') await request('venue', { revision, isOpen: action === 'open' })
    else await request('venue', { revision, pinEnabled: action === 'enable' })
    await refresh()
  })
}

async function showPin() {
  feedback.value = ''
  if (pin.value) {
    pin.value = ''
    return
  }
  const result = await request<AdminPin>('pin')
  if (tab.value === 'security' && result.revision === venue.value.revision) pin.value = result.pin
}

async function copyPin() {
  try {
    await navigator.clipboard.writeText(pin.value)
    feedback.value = 'コピーしました。'
  } catch {
    feedback.value = 'PINを選択して手動でコピーしてください。'
  }
}
</script>

<template>
  <XpTabs v-model="tab" :tabs="tabs" label="発表場の管理">
    <template #general>
      <XpGroupBox legend="発表場">
        <strong class="heading">{{ venue.isOpen ? '開催中' : '開催停止中' }}</strong>
        <p v-if="venue.openedAt">開始日時　{{ localTime(venue.openedAt) }}</p>
        <p v-else>開催を開始すると、新しいPINが発行されます。</p>
        <p>PIN認証　{{ venue.pinEnabled ? '有効' : '無効' }}</p>
        <XpButton :disabled="busy" @click="pending = venue.isOpen ? 'close' : 'open'">
          {{ venue.isOpen ? '開催終了' : '開催開始' }}
        </XpButton>
      </XpGroupBox>
    </template>
    <template #security>
      <XpGroupBox legend="入場制限">
        <div class="row">
          <span>PIN認証　{{ venue.pinEnabled ? '有効' : '無効' }}</span>
          <XpButton :disabled="busy" @click="pending = venue.pinEnabled ? 'disable' : 'enable'">
            {{ venue.pinEnabled ? '無効にする' : '有効にする' }}
          </XpButton>
        </div>
      </XpGroupBox>
      <XpGroupBox legend="入場用PIN">
        <template v-if="venue.isOpen">
          <div class="row">
            <output class="pin">{{ pin || '••••••' }}</output>
            <XpButton :disabled="busy" @click="run(showPin)">{{ pin ? '隠す' : '表示' }}</XpButton>
            <XpButton :disabled="!pin || busy" @click="copyPin">コピー</XpButton>
            <XpButton :disabled="busy" @click="pending = 'regenerate'">再生成</XpButton>
          </div>
          <span role="status">{{ feedback }}</span>
        </template>
        <span v-else>開催中にPINを確認できます。</span>
      </XpGroupBox>
    </template>
    <template #status>
      <div class="row">
        <span>WebSocket　{{ connection }}</span>
        <XpButton :disabled="busy" @click="run(refresh)">更新</XpButton>
      </div>
      <XpGroupBox legend="登壇者">
        <div class="row">
          <strong>{{ labels[presenter.state] }}</strong>
          <XpButton :disabled="busy || presenter.state === 'vacant'" @click="pending = 'kick'">強制退室</XpButton>
        </div>
        <template v-if="presenter.state !== 'vacant'">
          <div>入室日時　{{ localTime(presenter.joinedAt) }}</div>
          <div>経過時間　{{ elapsed }}</div>
          <div v-if="presenter.state === 'reconnecting'">復帰期限　{{ localTime(presenter.reconnectUntil) }}</div>
        </template>
      </XpGroupBox>
      <XpGroupBox :legend="`接続数（合計 ${stats.connections.total}）`">
        <div class="counts">
          <span>公開　{{ stats.connections.public }}</span>
          <span>参加者　{{ stats.connections.participant }}</span>
          <span>登壇者　{{ stats.connections.presenter }}</span>
          <span>管理者　{{ stats.connections.admin }}</span>
        </div>
      </XpGroupBox>
      <p>コメント保持件数　{{ stats.commentCount }} 件</p>
      <p>最終更新　{{ localTime(stats.observedAt) }}</p>
    </template>
    <template #about>
      <strong class="heading">LT だんまくん</strong>
      <p>CP-LT　バージョン {{ version }}</p>
      <XpGroupBox legend="クレジット">
        <a href="https://github.com/otusoa/web-comment-viewer" target="_blank" rel="noopener">otusoa / web-comment-viewer</a>
        <p>移植元　<a href="https://github.com/yuito-it/discord-comment-viewer" target="_blank" rel="noopener">yuito-it / discord-comment-viewer</a></p>
      </XpGroupBox>
      <XpGroupBox legend="ライセンス">
        <div>本体　ライセンス表記なし</div>
        <div>Vue・Vue Router・Vite・XP.css　MIT License</div>
      </XpGroupBox>
    </template>
  </XpTabs>
  <p v-if="error" role="alert">{{ error }}</p>
  <XpConfirmDialog v-if="pending" :title="actions[pending][0]" :confirm-label="actions[pending][0]"
    @cancel="pending = undefined" @confirm="confirmAction">
    <p>{{ actions[pending][1] }}</p>
  </XpConfirmDialog>
</template>

<style scoped lang="scss">
.heading { font-size: 1.25rem; color: var(--xp-accent); }
.row { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
.row > :first-child { margin-right: auto; }
.xp-tabs :deep(* + fieldset) { margin-top: .75rem; }
.counts { display: grid; grid-template-columns: repeat(2, 1fr); gap: .4rem; }
.pin { font: bold 1.4rem monospace; letter-spacing: .1em; user-select: all; }
[role="alert"] { color: var(--xp-error); }
</style>
