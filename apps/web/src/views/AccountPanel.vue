<script setup lang="ts">
import { ref } from 'vue'
import SessionList from './SessionList.vue'
import type { AdminStats } from 'shared'
import type { useAdminStats } from '../composables/useAdminStats'
import XpButton from '../components/xp/XpButton.vue'
import XpTextBox from '../components/xp/XpTextBox.vue'
import XpGroupBox from '../components/xp/XpGroupBox.vue'
import { copyText } from '../copyText'

type Stats = ReturnType<typeof useAdminStats>
const props = defineProps<{
  identity: NonNullable<AdminStats['identity']>
  owner: boolean
  locked: boolean
  request: Stats['request']
  run: Stats['run']
  refresh: Stats['refresh']
}>()
const name = ref(props.identity.name)
const current = ref('')
const password = ref('')
const confirm = ref('')
const message = ref('')
const copyFeedback = ref('')
const sessions = ref<InstanceType<typeof SessionList>>()

async function copyUserId() {
  copyFeedback.value = ''
  copyFeedback.value = await copyText(props.identity.id)
    ? 'ユーザーIDをコピーしました。'
    : 'ユーザーIDを選択して手動でコピーしてください。'
}

function save(action: 'name' | 'password') {
  message.value = ''
  if (action === 'password' && (password.value !== confirm.value || !password.value.trim())) {
    message.value = '新しいパスワードと確認入力を確認してください。'
    return
  }
  void props.run(async () => {
    const body = action === 'password' ? { current: current.value, password: password.value, confirm: confirm.value }
      : { name: name.value }
    await props.request('account', { action, ...body })
    current.value = password.value = confirm.value = ''
    if (action === 'name') await props.refresh()
    if (action === 'password') await sessions.value?.refresh()
    message.value = action === 'name' ? '表示名を変更しました。'
      : 'パスワードを変更し、他の端末からログアウトしました。'
  })
}
</script>

<template>
  <p>ユーザー名　{{ identity.username }}（{{ owner ? '管理者' : '運営者' }}）</p>
  <p v-if="owner">表示名　{{ identity.name }}<br>管理者の表示名とパスワードは環境変数で管理します。</p>
  <template v-else>
    <form @submit.prevent="save('name')">
      <XpTextBox v-model="name" label="表示名（50文字以内）" required maxlength="50" />
      <XpButton type="submit" :disabled="locked || !name.trim() || name.trim() === identity.name">表示名を変更</XpButton>
    </form>
    <XpGroupBox legend="パスワード変更">
      <form @submit.prevent="save('password')">
        <input type="hidden" name="username" autocomplete="username" :value="identity.username" />
        <XpTextBox v-model="current" id="operator-current-password" name="current-password" label="現在のパスワード"
          type="password" autocomplete="current-password" required />
        <XpTextBox v-model="password" id="operator-new-password" name="new-password" label="新しいパスワード（8～128文字）"
          type="password" autocomplete="new-password" minlength="8" maxlength="128" required />
        <XpTextBox v-model="confirm" id="operator-confirm-password" name="confirm-password" label="確認入力"
          type="password" autocomplete="new-password" required />
        <XpButton type="submit" :disabled="locked">変更して他の端末からログアウト</XpButton>
      </form>
    </XpGroupBox>
  </template>
  <XpGroupBox legend="ユーザーID">
    <p><code class="user-id">{{ identity.id }}</code></p>
    <p>監査ログでアカウントを識別するための変更できないIDです。</p>
    <XpButton type="button" @click="copyUserId">ユーザーIDをコピー</XpButton>
    <p v-if="copyFeedback" role="status">{{ copyFeedback }}</p>
  </XpGroupBox>
  <XpGroupBox legend="ログインセッション">
    <SessionList ref="sessions" :request :run :locked :username="identity.username" />
  </XpGroupBox>
  <p role="status">{{ message }}</p>
</template>

<style scoped>
form { display: grid; gap: 8px; margin-bottom: 10px; }
form button { justify-self: start; }
.user-id { overflow-wrap: anywhere; user-select: text; }
</style>
