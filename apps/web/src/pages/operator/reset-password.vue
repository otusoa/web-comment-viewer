<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import TurnstileWidget from '../../components/TurnstileWidget.vue'

const validatePassword = (v: string) => v.length >= 8 && v.length <= 128 && v.trim().length > 0
import XpButton from '../../components/xp/XpButton.vue'
import XpTextBox from '../../components/xp/XpTextBox.vue'
import XpWindow from '../../components/xp/XpWindow.vue'

const router = useRouter()
const turnstileToken = ref('')

const resetToken = ref('')
const verified = ref(false)
const verifying = ref(true)
const conflict = ref(false)
const busy = ref(false)
const error = ref('')

const password = ref('')
const confirmPassword = ref('')

onMounted(async () => {
  const hash = location.hash
  const match = hash.match(/token=([^&]+)/)
  if (match) {
    resetToken.value = decodeURIComponent(match[1])
    history.replaceState(null, '', location.pathname + location.search)
  }
  if (!resetToken.value) {
    error.value = '再設定URLが無効か、有効期限が切れています。'
    verifying.value = false
    return
  }
  try {
    const res = await fetch('/api/operator/password-resets/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: resetToken.value }),
    })
    if (res.status === 409) {
      conflict.value = true
      error.value = 'すでに管理画面にログインしています。ログアウトしてから操作してください。'
    } else if (!res.ok) {
      const data = await res.json().catch(() => null)
      error.value = data?.message ?? '再設定URLが無効か、有効期限が切れています。'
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
    const res = await fetch('/api/operator/reset-password', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(turnstileToken.value ? { 'x-turnstile-token': turnstileToken.value } : {}),
      },
      body: JSON.stringify({
        token: resetToken.value,
        password: password.value,
      }),
    })
    if (!res.ok) {
      const data = await res.json().catch(() => null)
      error.value = data?.message ?? 'パスワードの再設定に失敗しました。'
      return
    }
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
    <XpWindow title="パスワードの再設定" class="card" :closable="false">
      <p v-if="verifying">再設定URLを確認しています…</p>
      <template v-else-if="verified">
        <form class="form" @submit.prevent="submit">
          <XpTextBox v-model="password" label="新しいパスワード（8〜128文字）" type="password" autocomplete="new-password" :disabled="busy" />
          <XpTextBox v-model="confirmPassword" label="新しいパスワード（確認）" type="password" autocomplete="new-password" :disabled="busy" />
          <TurnstileWidget action="admin_login" @token="turnstileToken = $event ?? ''" />
          <XpButton type="submit" :disabled="busy">パスワードを再設定</XpButton>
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
