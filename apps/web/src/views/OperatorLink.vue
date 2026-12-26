<script setup lang="ts">
import { inject, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import XpWindow from '../components/xp/XpWindow.vue'
import XpButton from '../components/xp/XpButton.vue'
import XpTextBox from '../components/xp/XpTextBox.vue'
import TurnstileWidget from '../components/TurnstileWidget.vue'

const { kind } = defineProps<{ kind: 'register' | 'reset' }>()
const register = kind === 'register'
const router = useRouter()
const token = inject<() => string | null>('takeOperatorToken')!()
const valid = ref(false)
const busy = ref(false)
const error = ref('')
const challenge = ref<string | null>(null)
const username = ref('')
const name = ref('')
const password = ref('')
const confirm = ref('')
const invalid = 'このURLは無効です。元のURLを開き直すか、管理者に再発行を依頼してください。'

async function submit(check: boolean) {
  if (busy.value) return
  if (!token) { error.value = invalid; return }
  if (!check) {
    if (register && !name.value.trim()) { error.value = '表示名を入力してください。'; return }
    if (!password.value.trim()) { error.value = '空白だけのパスワードは使えません。'; return }
    if (password.value !== confirm.value) { error.value = 'パスワードが一致しません。'; return }
  }
  busy.value = true
  error.value = ''
  try {
    const headers = new Headers({ 'Content-Type': 'application/json' })
    if (challenge.value) headers.set('x-turnstile-token', challenge.value)
    challenge.value = null
    const response = await fetch('/api/operator/link', {
      method: 'POST', headers,
      body: JSON.stringify({ kind, token, check, ...(!check && {
        username: username.value, name: name.value, password: password.value, confirm: confirm.value,
      }) }),
    })
    if (response.ok) {
      if (check) valid.value = true
      else await router.replace('/admin/login')
      return
    }
    if ([409, 410].includes(response.status)) valid.value = false
    error.value = response.status === 409 ? '管理画面からログアウトした後、元のURLを開き直してください。'
      : response.status === 410 ? invalid
      : response.status === 422 ? 'このユーザー名は使用済みです。'
      : response.status === 429 ? '5分ほど待ってから元のURLを開き直してください。'
      : response.status === 400 ? '入力内容を確認してください。'
      : '処理できませんでした。時間をおいて再試行してください。'
  } catch {
    error.value = '通信に失敗しました。元のURLから再試行してください。'
  } finally {
    busy.value = false
  }
}
onMounted(() => submit(true))
</script>

<template>
  <main class="desktop">
    <XpWindow :title="register ? '運営者登録' : 'パスワード再設定'">
      <p v-if="busy" role="status">処理中です…</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <form v-if="valid" @submit.prevent="submit(false)">
        <template v-if="register">
          <XpTextBox v-model="username" id="operator-link-username" name="username" label="ユーザー名（半角英数字・_・. の3～30文字、変更不可）"
            pattern="[A-Za-z0-9_.]{3,30}" autocomplete="username" required />
          <XpTextBox v-model="name" label="表示名（50文字以内）" maxlength="50" required />
        </template>
        <XpTextBox v-model="password" id="operator-link-new-password" name="new-password" label="新しいパスワード（8～128文字）"
          type="password" autocomplete="new-password" minlength="8" maxlength="128" required />
        <XpTextBox v-model="confirm" id="operator-link-confirm-password" name="confirm-password" label="パスワードの確認"
          type="password" autocomplete="new-password" required />
        <TurnstileWidget v-if="!busy" :action="register ? 'operator_register' : 'operator_reset'" @token="challenge = $event" />
        <XpButton type="submit" :disabled="busy || challenge === null">{{ register ? '登録' : '再設定' }}してログイン画面へ</XpButton>
      </form>
      <RouterLink v-else-if="!busy" to="/admin/login">管理画面へ</RouterLink>
    </XpWindow>
  </main>
</template>

<style scoped>
.desktop { display: grid; place-items: center; padding: 16px; }
.window { width: min(420px, 100%); }
form { display: grid; gap: 10px; }
[role="alert"] { color: var(--xp-error); }
</style>
