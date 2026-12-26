<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { VenueEntryResult, VenueSessionStatus } from 'shared'
import XpButton from '../../components/xp/XpButton.vue'
import XpDialog from '../../components/xp/XpDialog.vue'
import XpWindow from '../../components/xp/XpWindow.vue'
import VenuePinDialog from '../../components/VenuePinDialog.vue'
import TurnstileWidget from '../../components/TurnstileWidget.vue'

const route = useRoute()
const router = useRouter()
const phase = ref<'checking' | 'auto' | 'pin' | 'admitted' | 'closed' | 'ended' | 'kicked' | 'failed'>('checking')
const token = ref<string | null>(null)
const busy = ref(false)
const reauth = ref(false)
const failure = ref('')
const blockedUntil = ref(0)
let request: AbortController | undefined
const invitationPin = ref<string | null>(null)
const submittingInvitationPin = ref(false)

async function checkEntry() {
  request?.abort()
  token.value = null
  phase.value = 'checking'
  failure.value = ''
  busy.value = false
  const controller = new AbortController()
  request = controller
  try {
    const response = await fetch('/api/venue/session', { cache: 'no-store', signal: controller.signal })
    if (!response.ok) throw new Error()
    const state: VenueSessionStatus = await response.json()
    if (controller.signal.aborted) return
    blockedUntil.value = state.retryAfter ? Date.now() + state.retryAfter * 1000 : 0
    if (!state.isOpen || state.admitted || !state.requiresPin) invitationPin.value = null
    if (!state.isOpen) phase.value = 'closed'
    else if (state.admitted) phase.value = 'admitted'
    else phase.value = state.requiresPin ? 'pin' : 'auto'
  } catch {
    if (controller.signal.aborted) return
    failure.value = '入場状態を取得できませんでした。'
    phase.value = 'failed'
  }
}

function autoEnter(value: string | null) {
  if (value === null || busy.value || phase.value !== 'auto') return
  token.value = value
  void enter()
}

async function enter(pin?: string) {
  if (busy.value || token.value === null) return
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (token.value) headers.set('x-turnstile-token', token.value)
  token.value = null
  const controller = new AbortController()
  request = controller
  const signal = controller.signal
  if (!pin) phase.value = 'checking'
  busy.value = true
  failure.value = ''
  try {
    const response = await fetch('/api/venue/enter', {
      method: 'POST',
      headers,
      body: JSON.stringify({ pin }),
      signal,
    })
    const result: VenueEntryResult = await response.json()
    if (signal.aborted) return
    switch (result.code) {
      case 'ENTRY_CHANGED':
        return checkEntry()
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
        if (response.status === 403 || response.status === 503) {
          failure.value = 'セキュリティチェックを確認できませんでした。再試行してください。'
          phase.value = 'failed'
          break
        }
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
  invitationPin.value = null
  reauth.value = true
  void checkEntry()
}

function home() {
  router.replace('/')
}

watch(() => route.path, () => {
  const hash = route.hash
  const pin = new URLSearchParams(hash.slice(1)).get('pin')
  invitationPin.value = pin && /^[0-9]{6}$/.test(pin) ? pin : null
  if (pin !== null) {
    void router.replace({ path: route.path, query: route.query, hash: '' })
  }
  reauth.value = false
  void checkEntry()
}, { immediate: true })

watch([phase, token, busy, invitationPin], ([currentPhase, currentToken, isBusy, pin]) => {
  if (currentPhase !== 'pin' || currentToken === null || isBusy || !pin) return
  invitationPin.value = null
  if (blockedUntil.value > Date.now()) return
  submittingInvitationPin.value = true
  void enter(pin).finally(() => { submittingInvitationPin.value = false })
})
onBeforeUnmount(() => request?.abort())
</script>

<template>
  <RouterView v-if="phase === 'admitted'" @reauth="recheck" @closed="phase = 'ended'" @kicked="phase = 'kicked'" />
  <main v-else class="desktop">
    <XpWindow v-if="phase === 'checking'" title="発表場">
      <p role="status">{{ invitationPin ? '招待リンクから入場しています…' : '入場できるか確認しています…' }}</p>
    </XpWindow>
    <XpWindow v-else-if="phase === 'auto'" title="発表場" closable @close="home">
      <TurnstileWidget action="room_entry" @token="autoEnter" />
    </XpWindow>
    <VenuePinDialog v-else-if="phase === 'pin'" :busy="busy" :error="failure" :ready="token !== null"
      :automatic-entry="invitationPin !== null || submittingInvitationPin"
      :blocked-until="blockedUntil" :reauth="reauth" @submit="$event ? enter($event) : checkEntry()" @cancel="home">
      <TurnstileWidget v-if="!busy" action="room_entry" @token="token = $event" />
    </VenuePinDialog>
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
        <XpButton @click="checkEntry()">再試行</XpButton>
        <XpButton @click="home">トップに戻る</XpButton>
      </template>
    </XpDialog>
  </main>
</template>
