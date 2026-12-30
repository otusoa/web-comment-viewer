<script setup lang="ts">
import IconWarning from '~icons/fluent/warning-24-regular'
import { computed, onMounted, ref } from 'vue'
import type { useAdminStats } from '../composables/useAdminStats'
import XpButton from '../components/xp/XpButton.vue'
import XpConfirmDialog from '../components/xp/XpConfirmDialog.vue'
import XpDialog from '../components/xp/XpDialog.vue'
import SessionList from './SessionList.vue'
import XpTextBox from '../components/xp/XpTextBox.vue'
import XpGroupBox from '../components/xp/XpGroupBox.vue'
import { copyText } from '../copyText'

type Stats = ReturnType<typeof useAdminStats>
type Person = { id: string; name: string; username: string; banned: boolean; createdAt: string }
type Link = { id: string; username?: string; userId?: string; createdAt: string; expiresAt: string; usedAt: string | null; revokedAt: string | null }
type Page = { users: Person[]; more: boolean; invitations: Link[]; resets: Link[] }
const props = defineProps<{ request: Stats['request']; run: Stats['run']; locked: boolean }>()
const page = ref(0)
const query = ref('')
const state = ref('all')
const hours = ref(24)
const data = ref<Page>()
const issued = ref('')
const feedback = ref('')
const durations = ['1時間', '6時間', '24時間', '3日', '7日']
const date = (value: string) => new Date(value).toLocaleString('ja-JP')
const status = (row: Link) => row.usedAt ? '使用済み' : row.revokedAt ? '失効' : Date.parse(row.expiresAt) <= Date.now() ? '期限切れ' : '有効'

async function load(index: number) {
  data.value = await props.request<Page>('operators', { action: 'list', query: query.value, state: state.value, page: index })
  page.value = index
}
function search(index: number) {
  void props.run(() => load(index))
}
const confirmations = {
  ban: ['アカウントの停止', '停止する', 'すべての端末からログアウトし、再設定URLも失効します。停止を解除するまでログインできません。'],
  restore: ['アカウントの停止解除', '解除する', '再びログインできるようになります。失効した再設定URLは復活しません。'],

  reset: ['パスワード再設定URLの発行', '発行する', '1時間有効なURLを発行します。以前の再設定URLは使えなくなります。'],
  delete: ['アカウントの完全削除', '完全に削除する', 'この操作は取り消せません。再登録には新しい招待が必要です。'],
  cancel: ['再設定URLの失効', '失効させる', 'この運営者の再設定URLが使えなくなります。現在のパスワードは変更されません。'],
  revoke: ['招待URLの失効', '失効させる', 'この招待URLは使えなくなります。'],
  revokeAll: ['招待URLの一括失効', 'すべて失効させる', '未使用の招待URLがすべて使えなくなります。登録済みの運営者には影響しません。'],
} as const
type Action = keyof typeof confirmations
const pending = ref<{ action: Action; id?: string; target?: string; username?: string }>()
const typedName = ref('')
const sessionOwner = ref<Person>()
const canConfirm = computed(() => !props.locked && !!pending.value &&
  (pending.value.action !== 'delete' || typedName.value === pending.value.username))

function change(action: Action, id?: string, person?: Person) {
  typedName.value = ''
  pending.value = { action, id, target: person && person.name + '（' + person.username + '）', username: person?.username }
}
function confirmChange() {
  if (!pending.value || !canConfirm.value) return
  const { action, id } = pending.value
  pending.value = undefined
  execute(action === 'revokeAll' ? 'revoke' : action, id, action === 'delete' ? typedName.value : undefined)
}
function execute(action: Exclude<Action, 'revokeAll'> | 'invite', id?: string, username?: string) {
  void props.run(async () => {
    feedback.value = issued.value = ''
    const result = await props.request<{ path?: string }>('operators', { action, id, username, hours: hours.value })
    if (result.path) issued.value = new URL(result.path, location.origin).href
    else feedback.value = '更新しました。'
    await load(action === 'delete' ? 0 : page.value)
  })
}
async function copy() {
  feedback.value = await copyText(issued.value) ? 'コピーしました。' : 'URLを選択してコピーしてください。'
}
async function copyUserId(person: Person) {
  feedback.value = ''
  feedback.value = await copyText(person.id)
    ? `${person.username}のユーザーIDをコピーしました。`
    : `${person.username}のユーザーIDを選択して手動でコピーしてください。`
}
onMounted(() => search(0))
</script>

<template>
  <XpDialog v-if="sessionOwner" :title="'セッション管理 ― ' + sessionOwner.username" confirm-label="閉じる"
    @close="sessionOwner = undefined">
    <SessionList :request :run :locked :username="sessionOwner.username" :user-id="sessionOwner.id" />
  </XpDialog>
  <XpConfirmDialog v-if="pending" :title="confirmations[pending.action][0]"
    :confirm-label="confirmations[pending.action][1]" :confirm-disabled="!canConfirm" @confirm="confirmChange"
    @cancel="pending = undefined">
    <div class="notice">
      <IconWarning class="ui-icon icon-heading icon-warning" aria-hidden="true" />
      <div>
        <strong v-if="pending.target">{{ pending.target }}</strong>
        <p>{{ confirmations[pending.action][2] }}</p>
      </div>
    </div>
    <XpTextBox v-if="pending.action === 'delete'" v-model="typedName" autocomplete="off"
      :label="'確認のため「' + pending.username + '」と入力してください。'" :spellcheck="false" />
  </XpConfirmDialog>
  <XpDialog v-if="issued" :title="issued.includes('/operator/reset#') ? 'パスワード再設定URL' : '運営者の招待URL'"
    @close="issued = ''">
    <p>このURLは一度しか表示されません。コピーして本人だけに共有してください。</p>
    <input class="issued" readonly :value="issued" aria-label="発行したURL"
      @focus="($event.target as HTMLInputElement).select()">
    <p role="status">{{ feedback }}</p>
    <template #actions>
      <div class="window-actions">
        <XpButton autofocus @click="copy">コピー</XpButton>
        <XpButton @click="issued = ''">閉じる</XpButton>
      </div>
    </template>
  </XpDialog>
  <p v-else role="status">{{ feedback }}</p>
  <XpGroupBox legend="アカウント管理">
    <form @submit.prevent="search(0)">
      <input v-model="query" type="search" maxlength="50" aria-label="ユーザー名・表示名・UUID" placeholder="ユーザー名・表示名・UUID">
      <select v-model="state" aria-label="アカウント状態">
        <option value="all">全件</option>
        <option value="active">有効</option>
        <option value="banned">停止</option>
      </select>
      <XpButton type="submit" :disabled="locked">検索・更新</XpButton>
    </form>
    <p v-if="data && !data.users.length">該当する運営者はいません。</p>
    <article v-for="person in data?.users" :key="person.id">
      <strong>{{ person.name }}（{{ person.username }}）</strong> {{ person.banned ? '停止中' : '有効' }}
      <div>登録　{{ date(person.createdAt) }}</div>
      <div>
        ユーザーID　<code class="user-id">{{ person.id }}</code>
        <XpButton size="small" type="button" :aria-label="`${person.username}のユーザーIDをコピー`" @click="copyUserId(person)">
          ユーザーIDをコピー
        </XpButton>
      </div>
      <XpButton size="small" :disabled="locked" @click="change(person.banned ? 'restore' : 'ban', person.id, person)">{{
        person.banned
          ? '停止解除' : '停止' }}</XpButton>
      <XpButton size="small" :disabled="locked || person.banned" @click="change('reset', person.id, person)">再設定URL発行</XpButton>
      <XpButton size="small" :disabled="locked" @click="sessionOwner = person">セッション管理</XpButton>
      <XpButton size="small" :disabled="locked" @click="change('delete', person.id, person)">完全削除</XpButton>
    </article>
    <div v-if="page || data?.more">
      <XpButton size="small" :disabled="locked || !page" @click="search(page - 1)">前へ</XpButton>
      {{ page + 1 }}
      <XpButton size="small" :disabled="locked || !data?.more" @click="search(page + 1)">次へ</XpButton>
    </div>
  </XpGroupBox>
  <XpGroupBox v-for="key in (['invitations', 'resets'] as const)" :key="key"
    :legend="key === 'invitations' ? '招待URL管理（有効なURLは最大10件）' : 'パスワード再設定URL管理（1時間）'">
    <div v-if="key === 'invitations'">
      <select v-model="hours" aria-label="招待期限">
        <option v-for="(n, i) in [1, 6, 24, 72, 168]" :key="n" :value="n">{{ durations[i] }}</option>
      </select>
      <XpButton size="small" :disabled="locked || (data?.invitations.filter(row => status(row) === '有効').length ?? 0) >= 10"
        @click="execute('invite')">招待URL発行</XpButton>
      <XpButton size="small" :disabled="locked || !data?.invitations.some(row => status(row) === '有効')" @click="change('revokeAll')">
        すべて失効</XpButton>
    </div>
    <p v-if="!data?.[key].length">発行履歴はありません。</p>
    <article v-for="row in data?.[key]" :key="row.id">
      <strong>{{ row.username }} {{ status(row) }}</strong>　発行 {{ date(row.createdAt) }} ～ {{ date(row.expiresAt) }}
      <XpButton size="small" v-if="status(row) === '有効'" :disabled="locked"
        @click="pending = { action: row.userId ? 'cancel' : 'revoke', id: row.userId ?? row.id, target: (row.username ?? '招待URL') + '（' + date(row.createdAt) + ' 発行）' }">
        失効</XpButton>
    </article>
  </XpGroupBox>
</template>

<style scoped>
article {
  border-top: 1px solid #bbb;
  padding: 6px 0;
  overflow-wrap: anywhere;
}

.user-id { user-select: text; }

button,
select {
  margin: 3px 4px 3px 0;
}

.notice {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 12px;
  align-items: start;
  overflow-wrap: anywhere;
}

.notice svg {
  filter: drop-shadow(1px 2px 1px #0005);
}

.notice p {
  margin: 4px 0 10px;
}

.issued {
  display: block;
  width: 100%;
  box-sizing: border-box;
}
</style>
