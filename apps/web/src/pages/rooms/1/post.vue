<script setup lang="ts">
import IconSend from '~icons/fluent/send-24-regular'
import IconWarning from '~icons/fluent/warning-24-regular'
import IconCheck from '~icons/fluent/checkmark-circle-24-regular'
import { computed, onBeforeUnmount, ref } from 'vue'
import { useTimeoutFn } from '@vueuse/core'
import { commentAvailability, postComment } from '../../../emergency'
import XpButton from '../../../components/xp/XpButton.vue'
import XpStatusBar from '../../../components/xp/XpStatusBar.vue'
import XpTextBox from '../../../components/xp/XpTextBox.vue'
import XpWindow from '../../../components/xp/XpWindow.vue'
import { useParticipantSocket } from '../../../composables/useParticipantSocket'
import { useUserRole } from '../../../composables/useUserRole'

const emit = defineEmits<{ reauth: []; closed: [] }>()
const { status } = useParticipantSocket(() => emit('reauth'), () => emit('closed'))
const { role } = useUserRole()
const canPostWhenPaused = computed(() => role.value === 'admin' || role.value === 'cohost')
const pausedMessage = '現在、コメント投稿が一時停止されています'
const availability = computed(() => commentAvailability(status.value, canPostWhenPaused.value))

const maxLength = 25
const presets = [
  '88888888', 'すごい！', 'なるほど！', 'www',
  'わかる', '勉強になる！', '気になる！', 'がんばれー！',
] as const
const text = ref('')
const sending = ref(false)
const { isPending: coolingDown, start: startCooldown } = useTimeoutFn(
  () => undefined, 1000, { immediate: false },
)
const sendDisabled = computed(() => !availability.value.canSend || sending.value || coolingDown.value)
const error = ref('')
const sent = ref(false)
const length = computed(() => Array.from(text.value).length)
const validationError = computed(() => {
  if (length.value > maxLength) return `コメントは${maxLength}文字以内で入力してください。`
  if (text.value && !text.value.trim()) return '空白以外の文字を入力してください。'
  return ''
})

let sentTimer: ReturnType<typeof setTimeout> | undefined

function clearFeedback() {
  error.value = ''
  sent.value = false
  if (sentTimer) {
    clearTimeout(sentTimer)
    sentTimer = undefined
  }
}

onBeforeUnmount(() => {
  if (sentTimer) {
    clearTimeout(sentTimer)
    sentTimer = undefined
  }
})

async function submit(preset?: typeof presets[number]) {
  if (sendDisabled.value || (!preset && (!text.value || validationError.value))) return

  clearFeedback()
  sending.value = true
  try {
    const { response, error: rejection } = await postComment({ text: preset ?? text.value })
    if (response.status === 403) {
      emit('reauth')
    } else if (response.status === 429) {
      startCooldown()
      error.value = '1秒待ってから再度送信してください。'
    } else if (rejection) {
      error.value = rejection
    } else if (!response.ok) {
      error.value = '送信できませんでした。時間をおいて再度お試しください。'
    } else {
      startCooldown()
      if (!preset) text.value = ''
      sent.value = true
      sentTimer = setTimeout(() => {
        sent.value = false
        sentTimer = undefined
      }, 3000)
    }
  } catch {
    error.value = '接続を確認してから再度送信してください。'
  } finally {
    sending.value = false
  }
}

function submitOnEnter(event: KeyboardEvent) {
  // IMEの変換確定ではブラウザーによってキーコード229が返る。
  if (event.isComposing || event.keyCode === 229 || event.shiftKey ||
      event.ctrlKey || event.altKey || event.metaKey) return
  event.preventDefault()
  if (!event.repeat) void submit()
}
</script>

<template>
  <main class="desktop">
    <XpWindow title="コメント投稿" closable @close="$router.push('/')">
      <XpButton @click="$router.push('/')">トップに戻る</XpButton>
      <p v-if="typeof status?.commentsPaused !== 'boolean'" role="status">コメント受付状態を確認しています…</p>
      <p v-else-if="status.commentsPaused" role="status">{{ canPostWhenPaused
        ? '一般参加者のコメント投稿は停止されています。運営権限により投稿できます' : pausedMessage }}</p>
      <form @submit.prevent="submit()">
        <XpTextBox v-model="text" label="コメント" multiline rows="4" required aria-describedby="comment-keys count feedback"
          :aria-invalid="Boolean(validationError)" :disabled="availability.paused" :readonly="sending"
          @input="clearFeedback" @keydown.enter="submitOnEnter" />
        <p id="comment-keys">Enterで送信、Shift+Enterで改行</p>
        <div class="window-actions">
          <XpButton type="submit" :disabled="sendDisabled || !text || Boolean(validationError)">
            <template #icon><IconSend /></template>
            送信
          </XpButton>
        </div>
      </form>
      <fieldset class="presets">
        <legend>定型文（押すとすぐに送信）</legend>
        <XpButton v-for="preset in presets" :key="preset" :disabled="sendDisabled" @click="submit(preset)">
          {{ preset }}
        </XpButton>
      </fieldset>
      <template #status>
        <XpStatusBar>
          <span id="feedback" role="status"
            :class="{ invalid: error || (!sending && !sent && validationError), success: sent }">
            <IconCheck v-if="sent && !sending && !error" class="ui-icon icon-success" aria-hidden="true" />
            <IconWarning v-else-if="!sending && (error || validationError)" class="ui-icon icon-danger" aria-hidden="true" />
            {{ sending ? '送信中…' : error || (sent ? '送信完了！' : validationError) }}
          </span>
          <template #detail>
            <span id="count">{{ length }} / {{ maxLength }}文字</span>
          </template>
        </XpStatusBar>
      </template>
    </XpWindow>
  </main>
</template>

<style scoped>
.presets {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr));
  gap: 6px;
  margin-top: 12px;
}

.presets button {
  min-height: 40px;
}

.invalid {
  color: var(--xp-error);
}

.success {
  color: var(--xp-success);
}
</style>
