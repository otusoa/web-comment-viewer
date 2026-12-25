<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import TurnstileWidget from '../../components/TurnstileWidget.vue'

const validateUsername = (v: string) => /^[a-zA-Z0-9_.]{3,30}$/.test(v)
const validatePassword = (v: string) => v.length >= 8 && v.length <= 128 && v.trim().length > 0
const normalizeDisplayName = (v: string) => {
  const t = v.trim()
  return t.length >= 1 && t.length <= 50 && !/[\u0000-\u001F\u007F]/.test(t) ? t : null
}
import XpButton from '../../components/xp/XpButton.vue'
import XpTextBox from '../../components/xp/XpTextBox.vue'
import XpWindow from '../../components/xp/XpWindow.vue'

const router = useRouter()
const turnstileToken = ref('')

const inviteToken = ref('')
const verified = ref(false)
const verifying = ref(true)
const conflict = ref(false)
const busy = ref(false)
const error = ref('')
const done = ref(false)

const username = ref('')
const displayName = ref('')
const password = ref('')
const confirmPassword = ref('')

onMounted(async () => {
  const hash = location.hash
  const match = hash.match(/token=([^&]+)/)
  if (match) {
    inviteToken.value = decodeURIComponent(match[1])
    history.replaceState(null, '', location.pathname + location.search)
  }
  if (!inviteToken.value) {
    error.value = '招待URLが無効か、有効期限が切れています。'
    verifying.value = false
    return
  }
  try {
    const res = await fetch('/api/operator/invitations/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: inviteToken.value }),
    })
    if (res.status === 409) {
      conflict.value = true
      error.value = 'すでに管理画面にログインしています。ログアウトしてから操作してください。'
    } else if (!res.ok) {
      const data = await res.json().catch(() => null)
      error.value = data?.message ?? '招待URLが無効か、有効期限が切れています。'
    } else {
      verified.value = true
    }
  } catch {
    error.value = '通信エラーが発生しました。'
  } finally {
    verifying.value = false
  }
})

async function submit() {
  if (busy.value) return
  error.value = ''
  if (!validateUsername(username.value)) {
    error.value = 'ユーザー名は3〜30文字の半角英数字・アンダースコア・ピリオドで入力してください。'
    return
  }
  if (!normalizeDisplayName(displayName.value)) {
    error.value = '表示名は1〜50文字（制御文字・改行不可）で入力してください。'
    return
  }
  if (!validatePassword(password.value)) {
    error.value = 'パスワードは8〜128文字（空白のみ不可）で入力してください。'
    return
  }
  if (password.value !== confirmPassword.value) {
    error.value = 'パスワード（確認）が一致しません。'
    return
  }

  busy.value = true
  try {
    const res = await fetch('/api/operator/register', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(turnstileToken.value ? { 'x-turnstile-token': turnstileToken.value } : {}),
      },
      body: JSON.stringify({
        token: inviteToken.value,
        username: username.value,
        displayName: displayName.value,
        password: password.value,
      }),
    })
    if (!res.ok) {
      const data = await res.json().catch(() => null)
      error.value = data?.message ?? '登録に失敗しました。'
      return
    }
    done.value = true
    await router.replace('/admin/login')
  } catch {
    error.value = '通信エラーが発生しました。'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main class="page">
    <XpWindow title="運営者アカウント登録" class="card" :closable="false">
      <p v-if="verifying">招待URLを確認しています…</p>
      <template v-else-if="verified && !done">
        <form class="form" @submit.prevent="submit">
          <XpTextBox v-model="username" label="ユーザー名（3〜30文字、半角英数字・_・.）" autocomplete="username" :disabled="busy" />
          <XpTextBox v-model="displayName" label="表示名（1〜50文字）" :disabled="busy" />
          <XpTextBox v-model="password" label="パスワード（8〜128文字）" type="password" autocomplete="new-password" :disabled="busy" />
          <XpTextBox v-model="confirmPassword" label="パスワード（確認）" type="password" autocomplete="new-password" :disabled="busy" />
          <TurnstileWidget action="admin_login" @token="turnstileToken = $event ?? ''" />
          <XpButton type="submit" :disabled="busy">登録する</XpButton>
        </form>
      </template>
      <p v-if="error" role="alert">{{ error }}</p>
      <div v-if="conflict" class="actions">
        <XpButton @click="router.push('/admin')">管理画面へ</XpButton>
      </div>
    </XpWindow>
  </main>
</template>

<style scoped>
.page { min-height: 100dvh; display: grid; place-items: center; padding: var(--xp-space); }
.card { width: min(26rem, 100%); }
.form { display: grid; gap: var(--xp-gap); }
.actions { margin-top: var(--xp-gap); }
</style>
