<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import type { CoHostPin } from 'shared'
import type { useAdminStats } from '../composables/useAdminStats'
import XpButton from '../components/xp/XpButton.vue'
import XpConfirmDialog from '../components/xp/XpConfirmDialog.vue'
import XpGroupBox from '../components/xp/XpGroupBox.vue'
import { coHostInvitation } from '../invitation'
import { copyText } from '../copyText'

const props = defineProps<{
  invite?: boolean
  coHostCache: { state: Ref<{ revision: number; expiresAt: string | null } | undefined> }
  revision: number
  isOpen: boolean
  locked: boolean
  request: ReturnType<typeof useAdminStats>['request']
  run: ReturnType<typeof useAdminStats>['run']
  refresh: ReturnType<typeof useAdminStats>['refresh']
}>()
const durationSelect = ref<HTMLSelectElement>()
const hours = ref<number | 'untilClose'>(1)
const pending = ref<'発行' | '再生成' | '失効'>()
const expiresAt = ref<string | null>()
const visible = ref('')
const feedback = ref('')
const manual = ref('')
let timer: number | undefined
let generation = 0

function reset() {
  generation++
  clearTimeout(timer)
  visible.value = manual.value = feedback.value = ''
  pending.value = undefined
  expiresAt.value = undefined
}
onBeforeUnmount(reset)

function remember(result: CoHostPin) {
  const expiresAt = result.pin ? result.expiresAt ?? 'untilClose' : null
  props.coHostCache.state.value = { revision: result.revision, expiresAt }
  return expiresAt
}

function showExpiration(value: string | null) {
  clearTimeout(timer)
  expiresAt.value = value
  if (value && value !== 'untilClose') {
    timer = window.setTimeout(() => {
      reset()
      expiresAt.value = null
      props.coHostCache.state.value = { revision: props.revision, expiresAt: null }
    }, Math.max(0, Date.parse(value) - Date.now()))
  }
}

async function load() {
  reset()
  const current = generation
  const cached = props.coHostCache.state.value
  if (cached?.revision === props.revision &&
    (cached.expiresAt === null || cached.expiresAt === 'untilClose' || Date.parse(cached.expiresAt) > Date.now())) {
    showExpiration(cached.expiresAt)
    return
  }
  props.coHostCache.state.value = undefined
  try {
    const result = await props.request<CoHostPin>('cohost')
    if (current !== generation) return
    if (result.revision !== props.revision) {
      await props.refresh()
      return
    }
    showExpiration(remember(result))
  } catch {
    if (current === generation) feedback.value = '取得に失敗しました。'
  }
}
watch(() => props.revision, load, { immediate: true })

async function openIssueDialog(action: '発行' | '再生成') {
  hours.value = props.isOpen ? 'untilClose' : 1
  pending.value = action
  await nextTick()
  if (props.isOpen) durationSelect.value?.focus()
}

function confirm() {
  const action = pending.value
  pending.value = undefined
  if (!action) return
  void props.run(async () => {
    const result = await props.request<CoHostPin>('cohost', {
      revision: props.revision, hours: action === '失効' ? null : hours.value,
    })
    remember(result)
    await props.refresh()
  })
}

async function usePin(copy: boolean) {
  const current = generation
  manual.value = feedback.value = ''
  const result = await props.request<CoHostPin>('cohost')
  if (current !== generation) return
  if (result.revision === props.revision) showExpiration(remember(result))
  if (!result.pin || result.revision !== props.revision) {
    await props.refresh()
    if (current === generation) await load()
    return
  }
  if (!copy) {
    visible.value = result.pin
    return
  }
  const text = props.invite ? coHostInvitation(location.origin, result.pin, result.expiresAt) : result.pin
  const copied = await copyText(text)
  if (current !== generation) return
  if (copied) feedback.value = 'コピーしました。'
  else manual.value = text
}
</script>

<template>
  <XpGroupBox legend="共同ホスト用PIN">
    <template v-if="expiresAt">
      <p>有効期限　{{ expiresAt === 'untilClose' ? 'この開催が終了するまで' : new Date(expiresAt).toLocaleString('ja-JP') }}</p>
      <template v-if="invite">
        <p>ログインURL、専用PIN、有効期限を含みます。運営者にだけ共有してください。</p>
        <XpButton :disabled="locked" @click="run(() => usePin(true))">招待文をコピー</XpButton>
      </template>
      <template v-else>
        <div class="row">
          <output>{{ visible || '••••••••••••' }}</output>
          <XpButton :disabled="locked" @click="visible ? visible = '' : run(() => usePin(false))">{{ visible ? '隠す' : '表示' }}</XpButton>
          <XpButton :disabled="locked" @click="run(() => usePin(true))">コピー</XpButton>
        </div>
        <p>再生成・失効すると共同ホスト全員がログアウトします。{{ expiresAt === 'untilClose'
          ? 'この開催の終了時にも自動で失効します。' : '開催終了後も期限までは有効です。' }}</p>
        <div class="row">
          <XpButton :disabled="locked" @click="openIssueDialog('再生成')">再生成</XpButton>
          <XpButton :disabled="locked" @click="pending = '失効'">失効</XpButton>
        </div>
      </template>
    </template>
    <template v-else-if="expiresAt === null">
      <p v-if="invite">「共同ホスト」タブで専用PINを発行してください。</p>
      <template v-else>
        <p>有効なPINはありません。開催前にも発行できます。</p>
        <XpButton :disabled="locked" @click="openIssueDialog('発行')">PINを発行</XpButton>
      </template>
    </template>
    <XpButton v-else-if="feedback" @click="load">再試行</XpButton>
    <span v-else>確認中…</span>
    <p v-if="feedback" role="status">{{ feedback }}</p>
    <template v-if="manual">
      <label>手動でコピーしてください。
        <textarea readonly :rows="invite ? 6 : 1" :value="manual" @focus="($event.target as HTMLTextAreaElement).select()" />
      </label>
      <XpButton @click="manual = ''">閉じる</XpButton>
    </template>
  </XpGroupBox>
  <XpConfirmDialog v-if="pending" :title="'共同ホスト用PINを' + pending" :confirm-label="pending"
    @cancel="pending = undefined" @confirm="confirm">
    <label v-if="pending !== '失効'">有効期間
      <select ref="durationSelect" v-model="hours">
        <option v-if="isOpen" value="untilClose">この開催が終了するまで</option>
        <option v-for="h of [1, 6, 12, 24]" :key="h" :value="h">{{ h }}時間</option>
      </select>
    </label>
    <p v-if="pending !== '失効' && hours === 'untilClose'">開催を終了すると専用PINは失効し、共同ホスト全員がログアウトします。</p>
    <p v-if="pending !== '発行'">現在のPINは使えなくなり、共同ホスト全員がログアウトします。</p>
    <p>この操作はすぐに反映されます。</p>
  </XpConfirmDialog>
</template>

<style scoped>
.row { display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; }
output { font: bold 1.25rem monospace; user-select: all; }
textarea { display: block; width: 100%; box-sizing: border-box; }
</style>
