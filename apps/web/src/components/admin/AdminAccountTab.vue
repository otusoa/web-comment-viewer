<script setup lang="ts">
import { ref } from 'vue'
import type { AdminAccountInfo } from 'shared'
import XpButton from '../xp/XpButton.vue'
import XpGroupBox from '../xp/XpGroupBox.vue'
import XpTextBox from '../xp/XpTextBox.vue'

const props = defineProps<{
  account: AdminAccountInfo | null
  locked: boolean
}>()
const emit = defineEmits<{ updated: [] }>()

const displayName = ref(props.account?.displayName ?? '')
const currentPassword = ref('')
const newPassword = ref('')
const confirmPassword = ref('')
const busy = ref(false)
const feedback = ref('')
const error = ref('')

const isAdmin = () => props.account?.role === 'admin'

async function runAction(fn: () => Promise<void>, successMessage: string) {
  if (busy.value || props.locked) return
  busy.value = true
  feedback.value = ''
  error.value = ''
  try {
    await fn()
    feedback.value = successMessage
  } catch (e) {
    error.value = e instanceof Error ? e.message : '操作に失敗しました'
  } finally {
    busy.value = false
  }
}

async function saveProfile() {
  await runAction(async () => {
    const res = await fetch('/api/admin/account/profile', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: displayName.value }),
    })
    if (!res.ok) {
      const data = await res.json().catch(() => null)
      throw new Error(data?.message ?? '表示名の変更に失敗しました')
    }
    emit('updated')
  }, '表示名を更新しました。')
}

async function changePassword() {
  if (newPassword.value !== confirmPassword.value) {
    error.value = '新しいパスワードが一致しません。'
    return
  }
  await runAction(async () => {
    const res = await fetch('/api/admin/account/password', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        currentPassword: currentPassword.value,
        newPassword: newPassword.value,
      }),
    })
    if (!res.ok) {
      const data = await res.json().catch(() => null)
      throw new Error(data?.message ?? 'パスワードの変更に失敗しました')
    }
    currentPassword.value = ''
    newPassword.value = ''
    confirmPassword.value = ''
  }, 'パスワードを変更し、他のセッションを失効しました。')
}

async function revokeOthers() {
  await runAction(async () => {
    const res = await fetch('/api/admin/account/sessions/revoke-others', { method: 'POST' })
    if (!res.ok) throw new Error('他セッションの失効に失敗しました')
  }, '他のセッションをすべて失効しました。')
}
</script>

<template>
  <div class="account-root">
    <XpGroupBox legend="アカウント情報">
      <dl class="account-meta">
        <dt>ロール</dt><dd>{{ account?.role === 'admin' ? '管理者' : '運営者' }}</dd>
        <dt>ユーザー名</dt><dd>{{ account?.username ?? '—' }}</dd>
        <dt>表示名</dt><dd>{{ account?.displayName ?? '—' }}</dd>
      </dl>
      <p v-if="isAdmin()" class="account-note">
        管理者のユーザー名・表示名・パスワードはサーバーの環境変数で管理されています。
      </p>
    </XpGroupBox>

    <XpGroupBox v-if="!isAdmin()" legend="表示名の変更">
      <form class="account-form" @submit.prevent="saveProfile">
        <XpTextBox v-model="displayName" label="表示名（1〜50文字）" :disabled="busy || locked" />
        <XpButton type="submit" :disabled="busy || locked">表示名を更新</XpButton>
      </form>
    </XpGroupBox>

    <XpGroupBox v-if="!isAdmin()" legend="パスワードの変更">
      <form class="account-form" @submit.prevent="changePassword">
        <XpTextBox v-model="currentPassword" label="現在のパスワード" type="password" autocomplete="current-password" :disabled="busy || locked" />
        <XpTextBox v-model="newPassword" label="新しいパスワード（8〜128文字）" type="password" autocomplete="new-password" :disabled="busy || locked" />
        <XpTextBox v-model="confirmPassword" label="新しいパスワード（確認）" type="password" autocomplete="new-password" :disabled="busy || locked" />
        <XpButton type="submit" :disabled="busy || locked">パスワードを変更</XpButton>
      </form>
    </XpGroupBox>

    <XpGroupBox legend="セッション管理">
      <p>現在のセッションを維持したまま、他の端末・ブラウザのセッションをすべて終了します。</p>
      <XpButton :disabled="busy || locked" @click="revokeOthers">他のセッションを一括失効</XpButton>
    </XpGroupBox>

    <p v-if="feedback" role="status">{{ feedback }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.account-root, .account-form { display: grid; gap: var(--xp-gap); }
.account-meta { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; margin: 0; }
.account-meta dt { font-weight: bold; }
.account-meta dd { margin: 0; }
.account-note { margin: 8px 0 0; color: var(--xp-muted); }
</style>
