<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type {
  InvitationDurationHours,
  OperatorAccountSummary,
  OperatorInvitationSummary,
  PasswordResetSummary,
  TokenStatus,
} from 'shared'
import XpButton from '../xp/XpButton.vue'
import XpGroupBox from '../xp/XpGroupBox.vue'
import XpTextBox from '../xp/XpTextBox.vue'

const props = defineProps<{ locked: boolean }>()

const subtab = ref<'accounts' | 'invitations' | 'resets'>('accounts')
const busy = ref(false)
const error = ref('')
const feedback = ref('')

// アカウント一覧
const operators = ref<OperatorAccountSummary[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const search = ref('')
const statusFilter = ref<'all' | 'active' | 'banned'>('all')
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)))

// 削除確認
const deleteTarget = ref<OperatorAccountSummary | null>(null)
const confirmUsername = ref('')

// 招待URL
const invitations = ref<OperatorInvitationSummary[]>([])
const inviteHours = ref<InvitationDurationHours>(24)
const issuedInviteUrl = ref('')

// 再設定URL
const resets = ref<PasswordResetSummary[]>([])
const issuedResetUrl = ref('')

const statusLabels: Record<TokenStatus, string> = {
  active: '有効',
  used: '使用済み',
  revoked: '失効',
  expired: '期限切れ',
}

async function fetchOperators() {
  const params = new URLSearchParams({
    page: String(page.value),
    status: statusFilter.value,
  })
  if (search.value.trim()) params.set('q', search.value.trim())
  const res = await fetch(`/api/admin/operators?${params}`, { cache: 'no-store' })
  if (!res.ok) throw new Error('運営者一覧の取得に失敗しました')
  const data = await res.json()
  operators.value = data.operators
  total.value = data.total
  page.value = data.page
  pageSize.value = data.pageSize
}

async function fetchInvitations() {
  const res = await fetch('/api/admin/invitations', { cache: 'no-store' })
  if (!res.ok) throw new Error('招待URL一覧の取得に失敗しました')
  const data = await res.json()
  invitations.value = data.invitations
}

async function fetchResets() {
  const res = await fetch('/api/admin/password-resets', { cache: 'no-store' })
  if (!res.ok) throw new Error('再設定URL一覧の取得に失敗しました')
  const data = await res.json()
  resets.value = data.resets
}

async function loadAll() {
  busy.value = true
  error.value = ''
  try {
    await Promise.all([fetchOperators(), fetchInvitations(), fetchResets()])
  } catch (e) {
    error.value = e instanceof Error ? e.message : '読み込みに失敗しました'
  } finally {
    busy.value = false
  }
}

onMounted(loadAll)

async function runAction(fn: () => Promise<void>, successMessage?: string) {
  if (busy.value || props.locked) return
  busy.value = true
  error.value = ''
  feedback.value = ''
  try {
    await fn()
    if (successMessage) feedback.value = successMessage
  } catch (e) {
    error.value = e instanceof Error ? e.message : '操作に失敗しました'
  } finally {
    busy.value = false
  }
}

async function banOperator(op: OperatorAccountSummary) {
  await runAction(async () => {
    const res = await fetch(`/api/admin/operators/${op.id}/ban`, { method: 'POST' })
    if (!res.ok) throw new Error('停止に失敗しました')
    await Promise.all([fetchOperators(), fetchResets()])
  }, `${op.username} を停止しました。`)
}

async function unbanOperator(op: OperatorAccountSummary) {
  await runAction(async () => {
    const res = await fetch(`/api/admin/operators/${op.id}/unban`, { method: 'POST' })
    if (!res.ok) throw new Error('停止解除に失敗しました')
    await fetchOperators()
  }, `${op.username} の停止を解除しました。`)
}

async function revokeSessions(op: OperatorAccountSummary) {
  await runAction(async () => {
    const res = await fetch(`/api/admin/operators/${op.id}/revoke-sessions`, { method: 'POST' })
    if (!res.ok) throw new Error('セッション失効に失敗しました')
    await fetchOperators()
  }, `${op.username} の全セッションを失効しました。`)
}

async function issueReset(op: OperatorAccountSummary) {
  await runAction(async () => {
    const res = await fetch(`/api/admin/operators/${op.id}/reset-password`, { method: 'POST' })
    if (!res.ok) {
      const data = await res.json().catch(() => null)
      throw new Error(data?.message ?? '再設定URLの発行に失敗しました')
    }
    const data = await res.json()
    issuedResetUrl.value = `${location.origin}/operator/reset-password#token=${data.token}`
    await Promise.all([fetchOperators(), fetchResets()])
  }, `${op.username} の再設定URLを発行しました。`)
}

async function confirmDeleteOperator() {
  const target = deleteTarget.value
  if (!target) return
  await runAction(async () => {
    const res = await fetch(`/api/admin/operators/${target.id}`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ confirmUsername: confirmUsername.value }),
    })
    if (!res.ok) {
      const data = await res.json().catch(() => null)
      throw new Error(data?.message ?? '削除に失敗しました')
    }
    deleteTarget.value = null
    confirmUsername.value = ''
    await Promise.all([fetchOperators(), fetchResets()])
  }, `${target.username} を完全に削除しました。`)
}

async function createInvitation() {
  await runAction(async () => {
    const res = await fetch('/api/admin/invitations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ expiresInHours: inviteHours.value }),
    })
    if (!res.ok) {
      const data = await res.json().catch(() => null)
      throw new Error(data?.message ?? '招待URLの発行に失敗しました')
    }
    const data = await res.json()
    issuedInviteUrl.value = `${location.origin}/operator/register#token=${data.token}`
    await fetchInvitations()
  }, '招待URLを発行しました（このURLは再表示できません）。')
}

async function revokeInvitation(id: string) {
  await runAction(async () => {
    const res = await fetch(`/api/admin/invitations/${id}`, { method: 'DELETE' })
    if (!res.ok) throw new Error('招待URLの失効に失敗しました')
    await fetchInvitations()
  }, '招待URLを失効しました。')
}

async function revokeAllInvitations() {
  await runAction(async () => {
    const res = await fetch('/api/admin/invitations', { method: 'DELETE' })
    if (!res.ok) throw new Error('一括失効に失敗しました')
    await fetchInvitations()
  }, '有効な招待URLをすべて失効しました。')
}

async function revokeReset(id: string) {
  await runAction(async () => {
    const res = await fetch(`/api/admin/password-resets/${id}`, { method: 'DELETE' })
    if (!res.ok) throw new Error('再設定URLの失効に失敗しました')
    await Promise.all([fetchOperators(), fetchResets()])
  }, '再設定URLを失効しました。')
}
</script>

<template>
  <div class="ops-root">
    <div class="ops-subtabs">
      <XpButton :aria-pressed="subtab === 'accounts'" :disabled="subtab === 'accounts'" @click="subtab = 'accounts'">アカウント管理</XpButton>
      <XpButton :aria-pressed="subtab === 'invitations'" :disabled="subtab === 'invitations'" @click="subtab = 'invitations'">招待URL管理</XpButton>
      <XpButton :aria-pressed="subtab === 'resets'" :disabled="subtab === 'resets'" @click="subtab = 'resets'">パスワード再設定URL</XpButton>
    </div>

    <div v-if="subtab === 'accounts'" class="ops-section">
      <XpGroupBox legend="検索・絞り込み">
        <div class="ops-filter">
          <XpTextBox v-model="search" label="ユーザー名・表示名" :disabled="busy || locked" @keydown.enter="page = 1; runAction(fetchOperators)" />
          <label class="ops-select">
            <span>状態</span>
            <select v-model="statusFilter" :disabled="busy || locked" @change="page = 1; runAction(fetchOperators)">
              <option value="all">全件</option>
              <option value="active">有効</option>
              <option value="banned">停止中</option>
            </select>
          </label>
          <XpButton :disabled="busy || locked" @click="page = 1; runAction(fetchOperators)">検索</XpButton>
        </div>
      </XpGroupBox>

      <XpGroupBox :legend="`運営者一覧（全${total}件）`">
        <div v-if="operators.length === 0" class="ops-empty">該当する運営者はいません。</div>
        <ul v-else class="ops-list">
          <li v-for="op in operators" :key="op.id" class="ops-item">
            <div class="ops-item-info">
              <strong>{{ op.displayName }}</strong> (@{{ op.username }})
              <span v-if="op.banned" class="ops-badge banned">停止中</span>
              <span v-else class="ops-badge active">有効</span>
            </div>
            <div class="ops-item-actions">
              <XpButton v-if="!op.banned" :disabled="busy || locked" @click="banOperator(op)">停止</XpButton>
              <XpButton v-else :disabled="busy || locked" @click="unbanOperator(op)">解除</XpButton>
              <XpButton :disabled="busy || locked" @click="revokeSessions(op)">全セッション失効</XpButton>
              <XpButton :disabled="busy || locked || op.banned" @click="issueReset(op)">再設定URL発行</XpButton>
              <XpButton :disabled="busy || locked" @click="deleteTarget = op; confirmUsername = ''">削除</XpButton>
            </div>
          </li>
        </ul>
        <div v-if="totalPages > 1" class="ops-pager">
          <XpButton :disabled="busy || locked || page <= 1" @click="page--; runAction(fetchOperators)">前へ</XpButton>
          <span>{{ page }} / {{ totalPages }}</span>
          <XpButton :disabled="busy || locked || page >= totalPages" @click="page++; runAction(fetchOperators)">次へ</XpButton>
        </div>
      </XpGroupBox>

      <XpGroupBox v-if="deleteTarget" :legend="`${deleteTarget.username} の完全削除`">
        <p>削除すると元に戻せません。確認のため対象ユーザー名（{{ deleteTarget.username }}）を入力してください。</p>
        <XpTextBox v-model="confirmUsername" label="確認用ユーザー名" :disabled="busy || locked" />
        <div class="ops-actions">
          <XpButton :disabled="busy || locked || !confirmUsername" @click="confirmDeleteOperator">完全削除を実行</XpButton>
          <XpButton :disabled="busy || locked" @click="deleteTarget = null; confirmUsername = ''">キャンセル</XpButton>
        </div>
      </XpGroupBox>
    </div>

    <div v-else-if="subtab === 'invitations'" class="ops-section">
      <XpGroupBox legend="招待URLの発行">
        <div class="ops-filter">
          <label class="ops-select">
            <span>有効期限</span>
            <select v-model.number="inviteHours" :disabled="busy || locked">
              <option :value="1">1時間</option>
              <option :value="6">6時間</option>
              <option :value="24">24時間（既定）</option>
              <option :value="72">3日</option>
              <option :value="168">7日</option>
            </select>
          </label>
          <XpButton :disabled="busy || locked" @click="createInvitation">招待URLを発行</XpButton>
          <XpButton :disabled="busy || locked" @click="revokeAllInvitations">有効なURLを一括失効</XpButton>
        </div>
        <div v-if="issuedInviteUrl" class="ops-issued">
          <XpTextBox :model-value="issuedInviteUrl" label="発行された招待URL（再表示不可）" readonly />
        </div>
      </XpGroupBox>

      <XpGroupBox legend="招待URL一覧">
        <div v-if="invitations.length === 0" class="ops-empty">招待URLはありません。</div>
        <ul v-else class="ops-list">
          <li v-for="inv in invitations" :key="inv.id" class="ops-item">
            <div class="ops-item-info">
              <span>状態: {{ statusLabels[inv.status] }}</span>
              <span>期限: {{ new Date(inv.expiresAt).toLocaleString('ja-JP') }}</span>
            </div>
            <div v-if="inv.status === 'active'" class="ops-item-actions">
              <XpButton :disabled="busy || locked" @click="revokeInvitation(inv.id)">失効</XpButton>
            </div>
          </li>
        </ul>
      </XpGroupBox>
    </div>

    <div v-else class="ops-section">
      <XpGroupBox v-if="issuedResetUrl" legend="発行された再設定URL（再表示不可）">
        <XpTextBox :model-value="issuedResetUrl" label="再設定URL" readonly />
      </XpGroupBox>

      <XpGroupBox legend="パスワード再設定URL一覧">
        <div v-if="resets.length === 0" class="ops-empty">再設定URLはありません。</div>
        <ul v-else class="ops-list">
          <li v-for="rst in resets" :key="rst.id" class="ops-item">
            <div class="ops-item-info">
              <strong>{{ rst.displayName }}</strong> (@{{ rst.username }})
              <span>状態: {{ statusLabels[rst.status] }}</span>
              <span>期限: {{ new Date(rst.expiresAt).toLocaleString('ja-JP') }}</span>
            </div>
            <div v-if="rst.status === 'active'" class="ops-item-actions">
              <XpButton :disabled="busy || locked" @click="revokeReset(rst.id)">失効</XpButton>
            </div>
          </li>
        </ul>
      </XpGroupBox>
    </div>

    <p v-if="feedback" role="status">{{ feedback }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.ops-root, .ops-section { display: grid; gap: var(--xp-gap); }
.ops-subtabs, .ops-filter, .ops-actions, .ops-pager, .ops-item-actions { display: flex; flex-wrap: wrap; gap: var(--xp-gap); align-items: flex-end; }
.ops-select { display: grid; gap: 2px; font-size: var(--xp-font-size); }
.ops-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
.ops-item { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; padding-bottom: 6px; border-bottom: 1px solid var(--xp-border-light); }
.ops-item-info { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.ops-badge { padding: 1px 6px; font-size: 11px; border: 1px solid currentColor; }
.ops-badge.banned { color: var(--xp-danger); }
.ops-issued { margin-top: 8px; }
.ops-empty { color: var(--xp-muted); }
</style>
