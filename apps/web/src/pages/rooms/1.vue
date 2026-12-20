<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { VenueEntryResult, VenueSessionStatus } from 'shared'
import XpButton from '../../components/xp/XpButton.vue'
import XpDialog from '../../components/xp/XpDialog.vue'
import XpWindow from '../../components/xp/XpWindow.vue'
import VenuePinDialog from '../../components/VenuePinDialog.vue'

const route = useRoute()
const router = useRouter()
const phase = ref<'checking' | 'pin' | 'admitted' | 'closed' | 'ended' | 'kicked' | 'failed'>('checking')
const busy = ref(false)
const reauth = ref(false)
const failure = ref('')
const blockedUntil = ref(0)
let request: AbortController | undefined

async function enter(pin?: string) {
  request?.abort()
  const controller = new AbortController()
  request = controller
  const signal = controller.signal
  if (!pin) phase.value = 'checking'
  busy.value = true
  failure.value = ''
  try {
    const response = await fetch('/api/venue/enter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
      signal,
    })
    const result: VenueEntryResult = await response.json()
    if (signal.aborted) return
    switch (result.code) {
      case 'OK': {
        // Cookie が保存できない環境で認証と再接続を繰り返さないよう確認する。
        const check = await fetch('/api/venue/session', { cache: 'no-store', signal })
        if (!check.ok) throw new Error()
        const session: VenueSessionStatus = await check.json()
        if (signal.aborted) return
        if (!session.isOpen) phase.value = 'closed'
        else if (session.admitted) phase.value = 'admitted'
        else {
          failure.value = '入場状態を確認できません。Cookieの設定を確認して再試行してください。'
          phase.value = 'failed'
        }
        break
      }
      case 'VENUE_CLOSED':
        phase.value = 'closed'
        break
      case 'PIN_REQUIRED':
        blockedUntil.value = 0
        phase.value = 'pin'
        break
      case 'PIN_INVALID':
        failure.value = `PINが違います。あと${result.remaining}回試せます。`
        break
      case 'PIN_BLOCKED':
        blockedUntil.value = Date.now() + result.retryAfter * 1000
        phase.value = 'pin'
        break
      default:
        throw new Error()
    }
  } catch {
    if (signal.aborted) return
    failure.value = '入場を確認できませんでした。通信状態を確認してください。'
    phase.value = 'failed'
  } finally {
    if (!signal.aborted) busy.value = false
  }
}

function recheck() {
  reauth.value = true
  void enter()
}

function home() {
  router.replace('/')
}

watch(() => route.path, () => {
  reauth.value = false
  void enter()
}, { immediate: true })
onBeforeUnmount(() => request?.abort())
</script>

<template>
  <RouterView v-if="phase === 'admitted'" @reauth="recheck" @closed="phase = 'ended'" @kicked="phase = 'kicked'" />
  <main v-else class="desktop">
    <XpWindow v-if="phase === 'checking'" title="発表場">
      <p role="status">入場できるか確認しています…</p>
    </XpWindow>
    <VenuePinDialog v-else-if="phase === 'pin'" :busy="busy" :error="failure"
      :blocked-until="blockedUntil" :reauth="reauth" @submit="enter" @cancel="home" />
    <XpDialog v-else-if="phase === 'ended'" title="開催終了" @close="home">
      <p role="alert">発表場の開催が終了しました。トップページに戻ります。</p>
    </XpDialog>
    <XpDialog v-else-if="phase === 'kicked'" title="強制退室" @close="home">
      <p role="alert">管理者が登壇を終了しました。トップページに戻ります。</p>
    </XpDialog>
    <XpDialog v-else-if="phase === 'closed'" title="発表場" confirm-label="トップに戻る" @close="home">
      <p role="alert">現在、発表場は開かれていません。</p>
    </XpDialog>
    <XpDialog v-else title="入場確認" @close="home">
      <p role="alert">{{ failure }}</p>
      <template #actions>
        <XpButton @click="enter()">再試行</XpButton>
        <XpButton @click="home">トップに戻る</XpButton>
      </template>
    </XpDialog>
  </main>
</template>
