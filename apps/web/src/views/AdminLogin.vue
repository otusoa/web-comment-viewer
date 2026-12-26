<script setup lang="ts">
import IconPersonKey from '~icons/fluent/person-key-24-regular'
import IconSignIn from '~icons/fluent/arrow-enter-24-regular'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import XpButton from '../components/xp/XpButton.vue'
import XpTextBox from '../components/xp/XpTextBox.vue'
import XpWindow from '../components/xp/XpWindow.vue'
import TurnstileWidget from '../components/TurnstileWidget.vue'
import { useHead } from '@unhead/vue'

useHead({
  title: 'ログイン - 発表場の管理',
})

defineProps<{ expired?: boolean }>()
const router = useRouter()
const username = ref('')
const password = ref('')
const coHost = ref(false)
const pin = ref('')
const ready = computed(() => coHost.value ? /^[a-hj-np-z2-9]{12}$/i.test(pin.value) : !!username.value.trim() && !!password.value)
const busy = ref(false)
const token = ref<string | null>(null)
const error = ref('')
const controller = new AbortController()
onBeforeUnmount(() => controller.abort())

watch(coHost, () => {
  token.value = null
  password.value = pin.value = error.value = ''
})

let preparation: Promise<boolean> | undefined

async function prepare() {
  const signal = controller.signal
  const request = async () => (await fetch('/api/operator/prepare', { method: 'POST', signal })).ok
  try {
    // 初回に複数タブを開いた場合も、対応ブラウザでは準備用Cookieの発行を直列化する。
    return await (navigator.locks ? navigator.locks.request('cp-lt-login', { signal }, request) : request())
  } catch {
    return false
  }
}

onMounted(() => { preparation = prepare() })

async function login() {
  if (busy.value || token.value === null || !ready.value) return
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (token.value) headers.set('x-turnstile-token', token.value)
  token.value = null
  busy.value = true
  error.value = ''
  try {
    if (!await preparation) {
      preparation = prepare()
      throw new Error()
    }
    const response = await fetch(coHost.value ? '/api/cohost/login' : '/api/auth/sign-in/username', {
      method: 'POST',
      headers,
      body: JSON.stringify(coHost.value ? { pin: pin.value } : { username: username.value.trim(), password: password.value }),
      signal: controller.signal,
    })
    if (response.ok) {
      await router.replace('/admin')
    } else if (response.status === 403 || response.status === 503) {
      error.value = 'セキュリティチェックを確認できませんでした。再試行してください。'
    } else if (response.status === 428) {
      preparation = prepare()
      error.value = 'ログイン画面の有効期限が切れました。もう一度お試しください。'
    } else if (response.status === 409) {
      error.value = '別のタブでログイン中か、認証状態が変わりました。管理画面を確認してください。'
    } else if (response.status === 429) {
      error.value = 'ログイン試行回数の上限に達しました。5分ほど待ってからお試しください。'
    } else if ([400, 401, 422].includes(response.status)) {
      error.value = coHost.value ? '共同ホスト用PINが違うか、有効期限が切れています。' : 'ユーザー名またはパスワードが違います。'
    } else {
      error.value = 'ログインできませんでした。管理者の認証設定を確認してください。'
    }
  } catch {
    error.value = 'サーバーに接続できません。通信状態を確認してください。'
  } finally {
    password.value = pin.value = ''
    busy.value = false
  }
}
</script>

<template>
  <XpWindow title="管理画面ログイン" class="login" :closable="!busy" @close="router.replace('/')">
    <form @submit.prevent="login" :aria-busy="busy">
      <p v-if="expired" role="alert">ログインセッションが終了しました<br />引き続き管理画面を利用するには、再度ログインしてください。</p>
      <div class="banner">
        <IconPersonKey class="ui-icon icon-heading" aria-hidden="true" />
        <div><strong>発表場の管理</strong><br />ログイン方法を選んでください。</div>
      </div>
      <div class="row">
        <XpButton :aria-pressed="!coHost" :disabled="busy || !coHost" @click="coHost = false">管理者・運営者</XpButton>
        <XpButton :aria-pressed="coHost" :disabled="busy || coHost" @click="coHost = true">共同ホスト</XpButton>
      </div>
      <XpTextBox v-if="coHost" v-model="pin" label="共同ホスト用PIN（半角英数字12文字）" type="password"
        autocomplete="one-time-code" maxlength="12" required :disabled="busy" />
      <XpTextBox v-else v-model="username" label="ユーザー名" name="username" autocomplete="username" autocapitalize="none"
        :spellcheck="false" required :disabled="busy" />
      <XpTextBox v-if="!coHost" v-model="password" label="パスワード" type="password" name="password" autocomplete="current-password"
        required :disabled="busy" />
      <TurnstileWidget v-if="!busy" :key="String(coHost)" :action="coHost ? 'cohost_login' : 'admin_login'" @token="token = $event" />
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="window-actions">
        <XpButton type="submit" :disabled="busy || token === null || !ready">
          <template #icon><IconSignIn /></template>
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

.row {
  display: flex;
  gap: var(--xp-space);
  margin-block: var(--xp-space);
  button { flex: 1; }
  [aria-pressed="true"] { color: var(--xp-accent); font-weight: bold; }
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
