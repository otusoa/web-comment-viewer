<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { useAdminStats } from '../composables/useAdminStats'
import XpButton from '../components/xp/XpButton.vue'
import XpConfirmDialog from '../components/xp/XpConfirmDialog.vue'
type Stats = ReturnType<typeof useAdminStats>
type Row = { id: string; current: boolean; os?: string; browser?: string; device?: string; ip?: string; createdAt: string; updatedAt: string; expiresAt: string }
const props = defineProps<{ request: Stats['request']; run: Stats['run']; locked: boolean; username: string; userId?: string }>()
const rows = ref<Row[]>()
const pending = ref<Row | 'all'>()
const date = (value: string) => new Date(value).toLocaleString('ja-JP')
async function refresh() {
  rows.value = await props.request<Row[]>('sessions', { action: 'list', userId: props.userId })
}
function revoke() {
  const target = pending.value
  if (!target || props.locked) return
  pending.value = undefined
  void props.run(async () => {
    if (target !== 'all') await props.request('sessions', { action: 'revoke', userId: props.userId, id: target.id })
    else if (props.userId) await props.request('operators', { action: 'sessions', id: props.userId })
    else await props.request('account', { action: 'others' })
    await refresh()
  })
}
defineExpose({ refresh })
onMounted(() => props.run(refresh))
</script>

<template>
  <div class="session-list">
    <XpButton :disabled="locked" @click="run(refresh)">一覧を更新</XpButton>
    <XpButton :disabled="locked || !rows?.some(row => !row.current)" @click="pending = 'all'">
      {{ userId ? '全セッションを失効' : '他のセッションを一括失効' }}
    </XpButton>
    <p v-if="rows?.length === 0">有効なセッションはありません。</p>
    <article v-for="row in rows" :key="row.id">
      <strong>{{ row.os || '不明' }} / {{ row.browser || '不明' }}</strong>
      <span v-if="row.current">（現在のセッション）</span>
      <div>端末種別（推定） {{ row.device || '不明' }}</div>
      <div>IPアドレス {{ row.ip || '不明' }}</div>
      <div>ログイン {{ date(row.createdAt) }}</div>
      <div>最終更新 {{ date(row.updatedAt) }}</div>
      <div>有効期限 {{ date(row.expiresAt) }}</div>
      <XpButton v-if="!row.current" :disabled="locked" @click="pending = row">失効させる</XpButton>
    </article>
    <XpConfirmDialog v-if="pending" title="セッション失効の確認" confirm-label="失効させる"
      :confirm-disabled="locked" @confirm="revoke" @cancel="pending = undefined">
      <p>{{ username }} の{{ pending === 'all' ? (userId ? '全セッション' : '現在以外のセッション') :
        (pending.os || '不明') + ' / ' + (pending.browser || '不明') + ' のセッション' }}を失効させますか？</p>
    </XpConfirmDialog>
  </div>
</template>

<style scoped>
.session-list { max-block-size: min(50vh, 32rem); overflow: auto; overflow-wrap: anywhere; }
article { border-top: 1px solid #aaa; padding: 8px 0; }
button { margin: 3px; }
</style>
