<script setup lang="ts">
import IconComment from '~icons/fluent/comment-24-regular'
import IconStop from '~icons/fluent/stop-24-regular'
import IconPlay from '~icons/fluent/play-24-regular'
import IconCheckmark from '~icons/fluent/checkmark-24-regular'
import IconCopy from '~icons/fluent/copy-24-regular'
import { ref } from 'vue'
import { useIntervalFn, useTimeoutFn } from '@vueuse/core'
import XpButton from './xp/XpButton.vue'
import type { useScreenCapture } from '../composables/useScreenCapture'
import { useCaptureDiagnostics } from '../composables/useCaptureDiagnostics'

const props = defineProps<{ capture: ReturnType<typeof useScreenCapture> }>()
const emit = defineEmits<{ comment: [text: string] }>()
const { rows, markdown } = useCaptureDiagnostics(props.capture)
const copying = ref(false)
const copied = ref(false)
const manualCopy = ref('')
const resetCopy = useTimeoutFn(() => { copied.value = false }, 1500, { immediate: false })
const message = ref('')
const samples = ['こんにちは！', 'なるほど〜', '👏👏👏', '画面見えてます！']
let index = 0
function sendSample() {
  emit('comment', samples[index++ % samples.length]!)
}
const { pause, resume, isActive } = useIntervalFn(sendSample, 3000, { immediate: false, immediateCallback: true })

async function copyResult() {
  if (copying.value) return
  const result = markdown.value
  copying.value = true
  resetCopy.stop()
  copied.value = false
  manualCopy.value = ''
  try {
    await navigator.clipboard.writeText(result)
    copied.value = true
    resetCopy.start()
  } catch {
    manualCopy.value = result
  } finally {
    copying.value = false
  }
}
</script>

<template>
  <fieldset>
    <legend>練習用コメント（このブラウザのみ）</legend>
    <form @submit.prevent="message.trim() ? emit('comment', message.trim()) : sendSample()">
      <input v-model="message" type="text" maxlength="25" aria-label="練習用コメント" placeholder="空欄ならサンプル" />
      <XpButton type="submit"><template #icon><IconComment /></template>流す</XpButton>
      <XpButton :icon-tone="isActive ? 'danger' : 'success'" :aria-pressed="isActive" @click="isActive ? pause() : resume()"><template #icon><IconStop v-if="isActive" /><IconPlay v-else /></template>
        {{ isActive ? '自動再生を停止' : '3秒ごとに流す' }}
      </XpButton>
    </form>
  </fieldset>
  <details>
    <summary>診断結果</summary>
    <dl>
      <template v-for="(value, label) in rows" :key="label">
        <dt>{{ label }}</dt><dd>{{ value }}</dd>
      </template>
    </dl>
    <p>時間と回数はこのページでの累計です。ブラウザ側の共有停止も終了回数に含まれる場合があります。</p>
    <XpButton :icon-tone="copied ? 'success' : undefined" :disabled="copying" @click="copyResult"><template #icon><IconCheckmark v-if="copied" /><IconCopy v-else /></template>{{ copied ? 'コピーしました' : '診断結果をコピー' }}</XpButton>
    <template v-if="manualCopy">
      <p role="status">自動でコピーできませんでした。下の診断結果を選択してコピーしてください。</p>
      <textarea readonly :value="manualCopy" aria-label="コピー用の診断結果" @focus="($event.target as HTMLTextAreaElement).select()" />
    </template>
  </details>
</template>

<style scoped>
form { display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center; }
input { flex: 1; min-width: 7rem; }
details { margin-block: 0.6rem; }
summary { cursor: pointer; }
dl { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
dd { margin: 0; overflow-wrap: anywhere; }
textarea { display: block; width: 100%; }
</style>
