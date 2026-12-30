<script setup lang="ts">
import IconDesktop from '~icons/fluent/desktop-24-regular'
import IconComment from '~icons/fluent/comment-24-regular'
import IconCopy from '~icons/fluent/copy-24-regular'
import IconPlay from '~icons/fluent/play-24-regular'
import IconStop from '~icons/fluent/stop-24-regular'
import IconRefresh from '~icons/fluent/arrow-clockwise-24-regular'
import IconKey from '~icons/fluent/key-24-regular'
import IconDismiss from '~icons/fluent/dismiss-circle-24-regular'
import IconUndo from '~icons/fluent/arrow-undo-24-regular'
import IconDelete from '~icons/fluent/delete-24-regular'
import IconSettings from '~icons/fluent/settings-24-regular'
import IconMail from '~icons/fluent/mail-24-regular'
import IconPeople from '~icons/fluent/people-24-regular'
import IconShield from '~icons/fluent/shield-24-regular'
import IconPerson from '~icons/fluent/person-24-regular'
import IconPulse from '~icons/fluent/pulse-24-regular'
import IconInfo from '~icons/fluent/info-24-regular'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { AdminPin, AdminStats, AdminVenue, UpdateVenueRequest } from 'shared'
import XpButton from '../components/xp/XpButton.vue'
import CoHostPanel from './CoHostPanel.vue'
import AccountPanel from './AccountPanel.vue'
import OperatorsPanel from './OperatorsPanel.vue'
import XpConfirmDialog from '../components/xp/XpConfirmDialog.vue'
import XpGroupBox from '../components/xp/XpGroupBox.vue'
import XpTabs from '../components/xp/XpTabs.vue'
import { useAdminStats } from '../composables/useAdminStats'
import { prepareEmergency, type EmergencyAction } from '../emergency'
import { copyText } from '../copyText'
import { invitation, rooms, type Room } from '../invitation'

declare const __APP_VERSION__: string
const version = __APP_VERSION__
const props = defineProps<{ initial: AdminStats; signingOut: boolean }>()
const emit = defineEmits<{ expired: []; logout: []; close: []; busy: [boolean] }>()
const { stats, connection, error, busy, request, refresh, run } =
  useAdminStats(props.initial, () => emit('expired'))
const admin = props.initial.role !== 'cohost'
const owner = props.initial.role === 'admin'
const roleLabel = owner ? '管理者' : admin ? '運営者' : '共同ホスト'
const tabs = [
  { id: 'general', label: '全般' },
  { id: 'invite', label: '招待' },
  ...(admin ? [
    { id: 'cohost', label: '共同ホスト' },
    { id: 'security', label: 'セキュリティ' },
    ...(owner ? [{ id: 'operators', label: '運営者' }] : []),
    { id: 'account', label: 'アカウント' },
  ] : []),
  { id: 'status', label: '状態' },
  { id: 'about', label: 'バージョン情報' },
]
const tab = ref('general')
const venue = computed(() => stats.value.venue)
const presenter = computed(() => stats.value.presenter)
const labels = { vacant: '空室', connected: '入室中', reconnecting: '再接続待ち' }
const pin = ref('')
const feedback = ref('')
const inviteFeedback = ref('')
const manualCopy = ref('')
const activeRoom = ref<Room>()
watch(busy, value => emit('busy', value))
const locked = computed(() => busy.value || props.signingOut)
const emergencyEnabled = computed(() => !locked.value && connection.value === '接続済み' && venue.value.isOpen)
const draft = ref<AdminVenue>()
const edited = computed(() => draft.value ?? venue.value)
const conflict = computed(() => !!draft.value && draft.value.revision !== venue.value.revision)

function toggle(key: 'isOpen' | 'pinEnabled') {
  const next = { ...edited.value, [key]: !edited.value[key] }
  draft.value = next.isOpen === venue.value.isOpen && next.pinEnabled === venue.value.pinEnabled
    ? undefined : next
}

const changes = computed(() => {
  const lines: string[] = []
  if (edited.value.isOpen !== venue.value.isOpen) {
    lines.push(edited.value.isOpen ? '開催を開始し、新しいPINを発行します。'
      : '開催を終了します。全員が退出し、PINとコメント履歴が削除されます。')
  }
  if (edited.value.pinEnabled !== venue.value.pinEnabled) {
    if (!edited.value.pinEnabled) lines.push('PIN認証を無効にします。開催中はPINなしで入場できます。')
    else if (venue.value.isOpen && edited.value.isOpen) lines.push('PIN認証を有効にします。参加者と登壇者は再入場が必要です。')
    else lines.push('PIN認証を有効にします。')
  }
  return lines.join(' ')
})
const actions = computed(() => ({
  apply: ['適用', changes.value],
  ok: ['保存して閉じる', changes.value],
  logout: ['ログアウト', draft.value ? '未保存の変更を破棄してログアウトしますか？' : 'ログアウトしますか？'],
  regenerate: ['PINを再生成', '現在のPINは使えなくなり、参加者と登壇者は再入場が必要です。'],
  kick: ['強制退室', '登壇枠を解放します。本人は再び入室できます。'],
  pause: ['投稿を停止', 'コメント投稿を一時停止しますか？'],
  resume: ['投稿を再開', 'コメント投稿を再開しますか？'],
  clear: ['弾幕を消去', '表示中および表示待ちの弾幕をすべて消去しますか？'],
}))
const pending = ref<keyof typeof actions.value>()
let emergency: ReturnType<typeof prepareEmergency> | undefined
const emergencyCancelled = '開催状態が変更されたため、操作を中止しました。'

function openEmergency(action: EmergencyAction) {
  if (!emergencyEnabled.value) return
  if (error.value === emergencyCancelled) error.value = ''
  emergency = prepareEmergency(action, venue.value)
  pending.value = action
}
const now = ref(performance.now())
let receivedAt = performance.now()
const timer = window.setInterval(() => { now.value = performance.now() }, 1000)
onBeforeUnmount(() => window.clearInterval(timer))
watch(stats, () => { receivedAt = now.value = performance.now() })
const coHostExpiresAt = computed(() => {
  const expiry = stats.value.coHostExpiresAt
  if (!expiry || expiry === 'untilClose') return expiry ?? null
  // 統計の観測時刻に受信後の経過時間を足し、端末の時計のずれを避ける。
  const serverNow = Date.parse(stats.value.observedAt) + (now.value - receivedAt)
  return Date.parse(expiry) > serverNow ? expiry : null
})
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
  inviteFeedback.value = manualCopy.value = ''
  pin.value = ''
  feedback.value = ''
  if (emergency && pending.value === emergency.action && !emergency.isCurrent(venue.value)) {
    error.value = emergencyCancelled
  }
  if (pending.value !== 'logout') pending.value = undefined
})

async function confirmAction() {
  const action = pending.value
  pending.value = undefined
  if (!action) return
  if (action === 'logout') return emit('logout')
  if (action === 'pause' || action === 'resume' || action === 'clear') {
    if (emergency?.action !== action) return
    if (!emergency.isCurrent(venue.value)) {
      error.value = emergencyCancelled
      return
    }
    if (!emergencyEnabled.value) return
    const { accessVersion } = emergency
    await run(async () => {
      try {
        if (action === 'clear') await request('comments/clear', { accessVersion })
        else {
          const saved = await request<AdminVenue>('comments', { accessVersion, paused: action === 'pause' })
          if (saved.revision >= venue.value.revision) stats.value.venue = saved
        }
      } catch (cause) {
        await refresh().catch(() => {})
        throw cause
      }
    })
    return
  }
  await run(async () => {
    if (action === 'kick') {
      await request('presenter/kick', {})
      return refresh()
    }
    const { revision, isOpen, pinEnabled } = edited.value
    const input: UpdateVenueRequest = admin ? { revision, isOpen, pinEnabled } : { revision, isOpen }
    const saved = action === 'regenerate'
      ? await request<AdminVenue>('pin/regenerate', { revision })
      : await request<AdminVenue>('venue', input)
    if (saved.revision >= venue.value.revision) stats.value.venue = saved
    if (action === 'regenerate') {
      if (draft.value) draft.value.revision = saved.revision
    } else {
      draft.value = undefined
      if (action === 'ok') emit('close')
    }
  })
}

async function showPin() {
  feedback.value = ''
  if (pin.value) {
    pin.value = ''
    return
  }
  const requestedTab = tab.value
  const result = await request<AdminPin>('pin')
  if (tab.value === requestedTab && result.revision === venue.value.revision) pin.value = result.pin
}

async function copyRoom(room: Room, withText: boolean) {
  inviteFeedback.value = manualCopy.value = ''
  const { revision, pinEnabled } = venue.value
  activeRoom.value = room
  const current = () => tab.value === 'invite' && venue.value.revision === revision
  const url = new URL(room.path, window.location.origin).href
  let text = url
  if (withText) {
    if (!venue.value.isOpen) return
    const result = pinEnabled ? await request<AdminPin>('pin') : undefined
    if (tab.value !== 'invite') return
    if (venue.value.revision !== revision || (result && result.revision !== revision)) {
      if (venue.value.revision === revision) await refresh()
      if (tab.value === 'invite') error.value = '設定が更新されました。もう一度コピーしてください。'
      return
    }
    text = invitation(room, url, result?.pin)
  }
  const copied = await copyText(text)
  if (!current()) return
  if (copied) inviteFeedback.value = `${room.role}用の${withText ? '招待文' : 'URL'}をコピーしました。`
  else manualCopy.value = text
}

async function copyPin() {
  feedback.value = await copyText(pin.value) ? 'コピーしました。' : 'PINを選択して手動でコピーしてください。'
}
</script>

<template>
  <p class="identity">{{ stats.identity?.name }}（{{ roleLabel }}）</p>
  <XpTabs v-model="tab" :tabs="tabs" label="発表場の管理">
    <template #icon-general><IconSettings /></template>
    <template #icon-invite><IconMail /></template>
    <template #icon-cohost><IconPeople /></template>
    <template #icon-security><IconShield /></template>
    <template #icon-operators><IconPeople /></template>
    <template #icon-account><IconPerson /></template>
    <template #icon-status><IconPulse /></template>
    <template #icon-about><IconInfo /></template>
    <template #operators>
      <OperatorsPanel v-if="owner && tab === 'operators'" :request :run :locked />
    </template>
    <template #account>
      <AccountPanel v-if="admin && stats.identity && tab === 'account'" :identity="stats.identity" :owner :request :refresh :run :locked />
    </template>
    <template #general>
      <XpGroupBox legend="発表場">
        <strong class="heading">{{ venue.isOpen ? '開催中' : '開催停止中' }}</strong>
        <p v-if="venue.openedAt">開始日時　{{ localTime(venue.openedAt) }}</p>
        <p v-else>開催を開始すると、新しいPINが発行されます。</p>
        <p>PIN認証　{{ venue.pinEnabled ? '有効' : '無効' }}</p>
        <XpButton :disabled="locked || conflict" :icon-tone="edited.isOpen !== venue.isOpen ? undefined : venue.isOpen ? 'danger' : 'success'" @click="toggle('isOpen')">
          <template #icon><IconUndo v-if="edited.isOpen !== venue.isOpen" /><IconStop v-else-if="venue.isOpen" /><IconPlay v-else /></template>
          {{ edited.isOpen !== venue.isOpen ? '変更を戻す' : venue.isOpen ? '開催終了' : '開催開始' }}
        </XpButton>
        <span v-if="edited.isOpen !== venue.isOpen"> 適用後に{{ edited.isOpen ? '開催開始' : '開催終了' }}</span>
      </XpGroupBox>
      <XpGroupBox v-if="owner || !admin" legend="緊急操作">
        <p role="status">コメント受付　{{ connection !== '接続済み' ? '確認中' : !venue.isOpen ? '未開催' : venue.commentsPaused ? '停止中' : '受付中' }}</p>
        <div class="row">
          <XpButton :disabled="!emergencyEnabled" :icon-tone="venue.commentsPaused ? 'success' : 'danger'" @click="openEmergency(venue.commentsPaused ? 'resume' : 'pause')">
            <template #icon><IconPlay v-if="venue.commentsPaused" /><IconStop v-else /></template>
            {{ venue.commentsPaused ? '投稿を再開' : '投稿を停止' }}
          </XpButton>
          <XpButton :disabled="!emergencyEnabled" icon-tone="danger" @click="openEmergency('clear')"><template #icon><IconDelete /></template>弾幕を消去</XpButton>
        </div>
      </XpGroupBox>
      <XpGroupBox legend="入場用PIN">
        <template v-if="venue.isOpen">
          <div class="row">
            <output class="pin">{{ pin || '••••••' }}</output>
            <XpButton size="small" :disabled="busy" @click="run(showPin)">{{ pin ? '隠す' : '表示' }}</XpButton>
            <XpButton size="small" :disabled="!pin || busy" @click="copyPin"><template #icon><IconCopy /></template>コピー</XpButton>
            <XpButton size="small" v-if="admin" :disabled="locked || conflict || !edited.isOpen" @click="pending = 'regenerate'"><template #icon><IconKey /></template>再生成</XpButton>
          </div>
          <span role="status">{{ feedback }}</span>
        </template>
        <span v-else>開催中にPINを確認できます。</span>
      </XpGroupBox>
      <p>招待文は「招待」タブからコピーできます。</p>
    </template>
    <template #invite>
      <p class="invite-note">
        <template v-if="!venue.isOpen">開催前の登壇者・参加者向け招待はURLのみコピーできます。</template>
        <template v-else-if="venue.pinEnabled">招待文にはURLと現在の入場用PINが含まれます。</template>
        <template v-else>PINなしで入場できます。招待文にはURLが含まれます。</template>
      </p>
      <XpGroupBox v-for="room in rooms" :key="room.path" :legend="`${room.role}用`">
        <div class="invite-row">
          <div class="destination">
            <IconDesktop v-if="room.role === '登壇者'" class="ui-icon icon-heading" aria-hidden="true" />
            <IconComment v-else class="ui-icon icon-heading" aria-hidden="true" />
            <strong>{{ room.role === '登壇者' ? '画面共有' : 'コメント投稿' }}</strong>
          </div>
          <XpButton size="small" :disabled="locked" :aria-label="`${room.role}用のURLをコピー`"
            @click="run(() => copyRoom(room, false))"><template #icon><IconCopy /></template>URLをコピー</XpButton>
          <XpButton size="small" :disabled="locked || !venue.isOpen" :aria-label="`${room.role}用の招待文をコピー`"
            @click="run(() => copyRoom(room, true))"><template #icon><IconCopy /></template>招待文をコピー</XpButton>
        </div>
        <div role="status" class="invite-result">{{ activeRoom?.path === room.path ? inviteFeedback : '' }}</div>
        <template v-if="manualCopy && activeRoom?.path === room.path">
          <label>手動でコピーしてください。
            <textarea readonly rows="5" :value="manualCopy" @focus="($event.target as HTMLTextAreaElement).select()" />
          </label>
          <XpButton @click="manualCopy = ''">閉じる</XpButton>
        </template>
      </XpGroupBox>
      <CoHostPanel v-if="admin && tab === 'invite'" :expires-at="coHostExpiresAt" invite :is-open="venue.isOpen"
        :revision="venue.revision" :locked="locked" :request="request" :run="run" :refresh="refresh" />
    </template>
    <template #cohost>
      <CoHostPanel v-if="admin && tab === 'cohost'" :expires-at="coHostExpiresAt" :is-open="venue.isOpen"
        :revision="venue.revision" :locked="locked" :request="request" :run="run" :refresh="refresh" />
    </template>
    <template #security>
      <XpGroupBox legend="入場制限">
        <div class="row">
          <span>PIN認証　{{ edited.pinEnabled ? '有効' : '無効' }}{{ edited.pinEnabled !== venue.pinEnabled ? '（未適用）' : ''
            }}</span>
          <XpButton :disabled="locked || conflict" @click="toggle('pinEnabled')">
            {{ edited.pinEnabled ? '無効にする' : '有効にする' }}
          </XpButton>
        </div>
      </XpGroupBox>
      <XpGroupBox legend="入場用PIN">
        <template v-if="venue.isOpen">
          <div class="row">
            <output class="pin">{{ pin || '••••••' }}</output>
            <XpButton size="small" :disabled="busy" @click="run(showPin)">{{ pin ? '隠す' : '表示' }}</XpButton>
            <XpButton size="small" :disabled="!pin || busy" @click="copyPin"><template #icon><IconCopy /></template>コピー</XpButton>
            <XpButton size="small" :disabled="locked || conflict || !edited.isOpen" @click="pending = 'regenerate'"><template #icon><IconKey /></template>再生成</XpButton>
          </div>
          <span role="status">{{ feedback }}</span>
        </template>
        <span v-else>開催中にPINを確認できます。</span>
      </XpGroupBox>
    </template>
    <template #status>
      <div class="row">
        <span>WebSocket　{{ connection }}</span>
        <XpButton :disabled="busy" @click="run(refresh)"><template #icon><IconRefresh /></template>更新</XpButton>
      </div>
      <XpGroupBox legend="登壇者">
        <div class="row">
          <strong>{{ labels[presenter.state] }}</strong>
          <XpButton :disabled="busy || presenter.state === 'vacant'" icon-tone="danger" @click="pending = 'kick'"><template #icon><IconDismiss /></template>強制退室</XpButton>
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
          <span>運営者　{{ stats.connections.operator }}</span>
          <span>共同ホスト　{{ stats.connections.cohost }}</span>
        </div>
      </XpGroupBox>
      <p>コメント保持件数　{{ stats.commentCount }} 件</p>
      <p>最終更新　{{ localTime(stats.observedAt) }}</p>
    </template>
    <template #about>
      <strong class="heading">LT だんまくん</strong>
      <p>CP-LT　バージョン {{ version }}</p>
      <XpGroupBox legend="クレジット">
        <a href="https://github.com/otusoa/web-comment-viewer" target="_blank" rel="noopener">otusoa /
          web-comment-viewer</a>
        <p>移植元　<a href="https://github.com/yuito-it/discord-comment-viewer" target="_blank" rel="noopener">yuito-it /
            discord-comment-viewer</a></p>
      </XpGroupBox>
      <XpGroupBox legend="ライセンス">
        <div>本体　MIT License</div>
        <div>Vue・Vue Router・Vite・XP.css　MIT License</div>
        <p><RouterLink to="/pub/license">ライセンス本文・外部ライブラリ一覧</RouterLink></p>
      </XpGroupBox>
    </template>
  </XpTabs>
  <p v-if="error" role="alert">{{ error }}</p>
  <div v-if="conflict" role="alert">
    設定が更新されました。
    <XpButton @click="draft = undefined; error = ''">編集を破棄して最新の設定を表示</XpButton>
  </div>
  <div class="window-actions">
    <XpButton class="logout" :disabled="locked" @click="pending = 'logout'">ログアウト</XpButton>
    <XpButton :disabled="locked || conflict" @click="draft ? pending = 'ok' : emit('close')">OK</XpButton>
    <XpButton :disabled="locked" @click="emit('close')">キャンセル</XpButton>
    <XpButton :disabled="locked || !draft || conflict" @click="pending = 'apply'">適用</XpButton>
  </div>
  <XpConfirmDialog v-if="pending" :title="actions[pending][0]" :confirm-label="actions[pending][0]"
    @cancel="pending = undefined" @confirm="confirmAction">
    <p>{{ actions[pending][1] }}</p>
    <p v-if="pending === 'kick' || pending === 'regenerate'">この操作はすぐに反映され、キャンセルでは取り消せません。</p>
  </XpConfirmDialog>
</template>

<style scoped lang="scss">
.identity { margin: 0 0 6px; overflow-wrap: anywhere; }
.window-actions {
  flex-shrink: 0;
}

.logout {
  margin-right: auto;
}

@media (max-width: 28rem) {
  .window-actions button {
    min-width: 0;
    padding-inline: 6px;
  }
}

textarea {
  width: 100%;
  display: block;
  box-sizing: border-box;
}

.invite-note {
  margin: 0 0 .75rem;
}

.invite-row {
  display: grid;
  grid-template-columns: 1fr auto auto;
  align-items: center;
  gap: .5rem;
}

.destination {
  display: flex;
  align-items: center;
  gap: .5rem;

  svg {
    color: var(--xp-accent);
    flex-shrink: 0;
  }
}

.invite-result:not(:empty) {
  margin-top: .5rem;
  color: var(--xp-success);
}

@media (max-width: 33rem) {
  .invite-row {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 7.5rem), 1fr));
  }

  .destination {
    grid-column: 1 / -1;
  }
}

.heading {
  font-size: 1.25rem;
  color: var(--xp-accent);
}

.row {
  display: flex;
  align-items: center;
  gap: .5rem;
  flex-wrap: wrap;
}

.row> :first-child {
  margin-right: auto;
}

.xp-tabs :deep(* + fieldset) {
  margin-top: .75rem;
}

.counts {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: .4rem;
}

.pin {
  font: bold 1.4rem monospace;
  letter-spacing: .1em;
  user-select: all;
}

[role="alert"] {
  color: var(--xp-error);
}
</style>
