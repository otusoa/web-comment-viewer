<script setup lang="ts">
import { ref } from 'vue'
import { useIntervalFn, useTimeoutFn } from '@vueuse/core'
import type { Ref } from 'vue'
import XpButton from './xp/XpButton.vue'
import type { useScreenCapture } from '../composables/useScreenCapture'
import { useCaptureDiagnostics } from '../composables/useCaptureDiagnostics'

const props = defineProps<{
  capture: ReturnType<typeof useScreenCapture>
  pipVideo: Ref<HTMLVideoElement | undefined>
  experimentalPipAvailable: boolean
}>()
const emit = defineEmits<{ comment: [text: string]; experimental: [] }>()
const { rows, markdown } = useCaptureDiagnostics(props.capture, props.pipVideo)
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
      <XpButton icon="comment" type="submit">流す</XpButton>
      <XpButton :icon="isActive ? 'stop' : 'play'" :aria-pressed="isActive" @click="isActive ? pause() : resume()">
        {{ isActive ? '自動再生を停止' : '3秒ごとに流す' }}
      </XpButton>
    </form>
  </fieldset>
  <fieldset>
    <legend>実験機能</legend>
    <p>Document PiP の小窓から画面収録を開始し、従来方式と比較します。</p>
    <XpButton icon="pip"
      :disabled="!experimentalPipAvailable || capture.selecting.value || !!capture.stream.value"
      @click="emit('experimental')">
      小窓から画面収録（実験的）
    </XpButton>
    <p v-if="!experimentalPipAvailable" role="status">
      このブラウザは Document PiP に対応していません。下の従来の「画面収録開始」を利用してください。
    </p>
    <p v-else-if="capture.stream.value" role="status">
      実験方式を試すには、現在の画面収録を停止してから小窓を開いてください。
    </p>
  </fieldset>
  <details>
    <summary>診断結果</summary>
    <dl>
      <template v-for="(value, label) in rows" :key="label">
        <dt>{{ label }}</dt><dd>{{ value }}</dd>
      </template>
    </dl>
    <p>映像更新は画面内容が静止している間は増えない場合があります。時間と回数はこのページでの累計です。</p>
    <p>ブラウザ側の共有停止も終了回数に含まれる場合があります。</p>
    <XpButton :icon="copied ? 'done' : 'copy'" :disabled="copying" @click="copyResult">{{ copied ? 'コピーしました' : '診断結果をコピー' }}</XpButton>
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
