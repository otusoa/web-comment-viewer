<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { computed } from 'vue'
import XpButton from './xp/XpButton.vue'
import XpWindow from './xp/XpWindow.vue'

const props = defineProps<{ status?: number }>()
const wait = 'しばらく待ってから、もう一度お試しください。'
const messages: Partial<Record<number, [string, string]>> = {
  400: ['リクエストが正しくありません', 'URLを確認して、もう一度開いてください。'],
  401: ['ログインが必要です', 'ログインしてから、もう一度開いてください。'],
  403: ['アクセスできません', 'このページを開く権限があるか、主催者にご確認ください。'],
  404: ['ページが見つかりません', 'URLをご確認ください。招待リンクから開いた場合は、主催者に最新のリンクをお問い合わせください。'],
  405: ['この操作には対応していません', 'トップページから目的のページを開き直してください。'],
  410: ['このページは公開を終了しました', '最新のリンクを主催者にお問い合わせください。'],
  429: ['アクセス回数が上限に達しました', wait],
  500: ['サーバーでエラーが発生しました', '時間をおいても解決しない場合は、主催者にお知らせください。'],
  502: ['サーバーから正常な応答がありません', wait],
  503: ['一時的に利用できません', wait],
  504: ['サーバーの応答がタイムアウトしました', wait],
}
const message = computed(() => {
  if (!props.status) return ['画面を表示できません', 'ページを再読み込みしてください。']
  return messages[props.status] ?? (props.status >= 500
    ? ['サーバーでエラーが発生しました', wait]
    : ['ページを開けません', 'URLやアクセス権限をご確認ください。'])
})
useHead(() => ({ title: `${props.status ?? ''} ${message.value[0]} | LT だんまくん`.trim() }))

function home() {
  window.location.replace('/')
}

function reload() {
  window.location.reload()
}
</script>

<template>
  <main class="desktop">
    <XpWindow :title="status ? `発表場 — エラー ${status}` : '発表場 — エラー'">
      <div class="message">
        <span aria-hidden="true">×</span>
        <div>
          <h1>{{ message[0] }}</h1>
          <p>{{ message[1] }}</p>
        </div>
      </div>
      <div class="window-actions">
        <XpButton v-if="!status || status >= 500 || status === 429" @click="reload">再読み込み</XpButton>
        <XpButton @click="home">トップページへ戻る</XpButton>
      </div>
    </XpWindow>
  </main>
</template>

<style scoped>
.message {
  display: flex;
  gap: var(--xp-space);
}

.message span {
  flex: none;
  width: 2.5rem;
  height: 2.5rem;
  border: 2px solid white;
  border-radius: 50%;
  background: radial-gradient(at 35% 20%, #ff9479, #e6250b 50%, #920000);
  box-shadow: 1px 2px 3px #0005;
  color: white;
  text-align: center;
  font: bold 2rem/2.5rem Arial, sans-serif;
}

h1 {
  margin: 0;
  font-size: 1.2rem;
}

p {
  margin: 0.5rem 0 0;
}
</style>
