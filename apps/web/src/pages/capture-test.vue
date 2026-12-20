<script setup lang="ts">
import { ref } from 'vue'
import { useClipboard } from '@vueuse/core'
import CaptureSettingsDialog from '../components/CaptureSettingsDialog.vue'
import TurnstileWidget from '../components/TurnstileWidget.vue'
import XpButton from '../components/xp/XpButton.vue'
import XpWindow from '../components/xp/XpWindow.vue'
import XpGroupBox from '../components/xp/XpGroupBox.vue'
import { useScreenCapture } from '../composables/useScreenCapture'
import { useCaptureDiagnostics } from '../composables/useCaptureDiagnostics'

const capture = useScreenCapture()
const { video, stream, startCapture, stopCapture, selecting, error, captureWarning } = capture
const { rows, markdown } = useCaptureDiagnostics(capture)
const { copy, copied } = useClipboard({ legacy: true })
const manualCopy = ref(false)
const phase = ref<'challenge' | 'checking' | 'ready' | 'failed'>('challenge')

async function verify(token: string | null) {
  if (token === null || phase.value !== 'challenge') return
  phase.value = 'checking'
  try {
    const response = await fetch('/api/capture-test', {
      method: 'POST', headers: { 'x-turnstile-token': token }, signal: AbortSignal.timeout(15000),
    })
    if (!response.ok || (await response.json()).verified !== true) throw new Error()
    phase.value = 'ready'
  } catch {
    phase.value = 'failed'
  }
}

async function copyResult() {
  try {
    await copy(markdown.value)
    manualCopy.value = !copied.value
  } catch {
    manualCopy.value = true
  }
}
</script>

<template>
  <main class="desktop">
    <XpWindow title="画面収録の動作確認" closable @close="$router.push('/')">
      <TurnstileWidget v-if="phase === 'challenge'" action="capture_test" @token="verify" />
      <p v-else-if="phase === 'checking'" role="status">確認中…</p>
      <div v-else-if="phase === 'failed'">
        <p role="alert">セキュリティチェックに失敗しました。</p>
        <XpButton @click="phase = 'challenge'">再試行</XpButton>
      </div>
      <template v-else>
        <video v-show="stream" ref="video" muted autoplay playsinline aria-label="画面収録プレビュー"></video>
        <p v-if="error || captureWarning" role="alert">{{ error || captureWarning }}</p>
        <div class="window-actions">
          <CaptureSettingsDialog :capture="capture" />
          <XpButton v-if="stream" @click="stopCapture">画面収録停止</XpButton>
          <XpButton :disabled="selecting" @click="startCapture">
            {{ selecting ? '選択中…' : stream ? '再共有' : '画面収録開始' }}
          </XpButton>
        </div>
        <XpGroupBox legend="診断結果">
          <dl>
            <template v-for="(value, label) in rows" :key="label">
              <dt>{{ label }}</dt><dd>{{ value }}</dd>
            </template>
          </dl>
          <p>時間と回数はこのページでの累計です。ブラウザ側の共有停止も終了回数に含まれる場合があります。</p>
          <XpButton @click="copyResult">{{ copied ? 'コピーしました' : '診断結果をコピー' }}</XpButton>
          <textarea v-if="manualCopy" readonly :value="markdown" aria-label="コピー用の診断結果" @focus="($event.target as HTMLTextAreaElement).select()" />
        </XpGroupBox>
      </template>
      <p><RouterLink to="/">トップに戻る</RouterLink></p>
    </XpWindow>
  </main>
</template>

<style scoped>
.desktop { --xp-window-width: 40rem; }
.desktop > .window { max-height: calc(100dvh - 2 * var(--xp-space)); }
video { width: 100%; height: 30dvh; background: var(--player-bg); object-fit: contain; }
.window-actions { flex-wrap: wrap; margin-block: var(--xp-space); }
dl { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
dd { margin: 0; overflow-wrap: anywhere; }
textarea { display: block; width: 100%; }
</style>
