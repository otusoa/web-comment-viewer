<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { useRouter } from 'vue-router'
import XpButton from '../components/xp/XpButton.vue'
import XpTextBox from '../components/xp/XpTextBox.vue'
import XpWindow from '../components/xp/XpWindow.vue'
import TurnstileWidget from '../components/TurnstileWidget.vue'
import { useHead } from '@unhead/vue'

useHead({
  title: 'ログイン - 発表場の管理',
})

const router = useRouter()
const username = ref('')
const password = ref('')
const busy = ref(false)
const token = ref<string | null>(null)
const error = ref('')
const controller = new AbortController()
onBeforeUnmount(() => controller.abort())

async function login() {
  if (busy.value || token.value === null || !username.value.trim() || !password.value) return
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (token.value) headers.set('x-turnstile-token', token.value)
  token.value = null
  busy.value = true
  error.value = ''
  try {
    const response = await fetch('/api/auth/sign-in/username', {
      method: 'POST',
      headers,
      body: JSON.stringify({ username: username.value.trim(), password: password.value }),
      signal: controller.signal,
    })
    if (response.ok) {
      await router.replace('/admin')
    } else if (response.status === 403 || response.status === 503) {
      error.value = 'セキュリティチェックを確認できませんでした。再試行してください。'
    } else if (response.status === 429) {
      error.value = 'ログイン試行回数の上限に達しました。5分ほど待ってからお試しください。'
    } else if ([400, 401, 422].includes(response.status)) {
      error.value = 'ユーザーIDまたはパスワードが違います。'
    } else {
      error.value = 'ログインできませんでした。管理者の認証設定を確認してください。'
    }
  } catch {
    error.value = 'サーバーに接続できません。通信状態を確認してください。'
  } finally {
    password.value = ''
    busy.value = false
  }
}
</script>

<template>
  <XpWindow title="管理者ログイン" class="login" :closable="!busy" @close="router.replace('/')">
    <form @submit.prevent="login" :aria-busy="busy">
      <div class="banner">
        <span class="withicons-suite--user-key"></span>
        <div><strong>発表場の管理</strong><br />管理者のユーザーIDとパスワードを入力してください。</div>
      </div>
      <XpTextBox v-model="username" label="ユーザーID" name="username" autocomplete="username" autocapitalize="none"
        :spellcheck="false" required :disabled="busy" />
      <XpTextBox v-model="password" label="パスワード" type="password" name="password" autocomplete="current-password"
        required :disabled="busy" />
      <TurnstileWidget v-if="!busy" action="admin_login" @token="token = $event" />
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="window-actions">
        <XpButton type="submit" :disabled="busy || token === null || !username.trim() || !password">
          {{ busy ? 'ログイン中…' : 'ログイン' }}
        </XpButton>
        <XpButton :disabled="busy" @click="router.replace('/')">キャンセル</XpButton>
      </div>
    </form>
  </XpWindow>
</template>

<style scoped lang="scss">
.login {
  --xp-window-width: 27rem;
}

.banner {
  display: flex;
  align-items: center;
  gap: var(--xp-space);
  margin: var(--xp-space);
  padding: var(--xp-space);
  background: linear-gradient(110deg, #d6e7ff, white 78%);
  border-bottom: 1px solid #aaa99e;

  svg {
    flex: none;
  }

  strong {
    color: var(--xp-accent);
    font-size: 1.15rem;
  }
}

.field-row-stacked+.field-row-stacked {
  margin-top: var(--xp-space);
}

.login :deep(input) {
  box-sizing: border-box;
  width: 100%;
  height: 2rem;
}

[role="alert"] {
  color: var(--xp-error);
}
</style>
