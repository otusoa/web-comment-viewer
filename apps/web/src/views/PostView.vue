<script setup lang="ts">
import { computed, ref } from 'vue'
import type { CreateCommentRequest } from 'shared'

const maxLength = 200
const text = ref('')
const sending = ref(false)
const error = ref('')
const sent = ref(false)
const length = computed(() => Array.from(text.value).length)
const validationError = computed(() => {
  if (length.value > maxLength) return `コメントは${maxLength}文字以内で入力してください。`
  if (text.value && !text.value.trim()) return '空白以外の文字を入力してください。'
  return ''
})

function clearFeedback() {
  error.value = ''
  sent.value = false
}

async function submit() {
  if (sending.value || !text.value || validationError.value) return

  clearFeedback()
  sending.value = true
  const body: CreateCommentRequest = { text: text.value }
  try {
    const response = await fetch('/api/comments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (response.status === 429) {
      error.value = '1秒待ってから再度送信してください。'
    } else if (!response.ok) {
      error.value = '送信できませんでした。時間をおいて再度お試しください。'
    } else {
      text.value = ''
      sent.value = true
    }
  } catch {
    error.value = '接続を確認してから再度送信してください。'
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <main class="panel">
    <h1>コメント投稿</h1>
    <form @submit.prevent="submit">
      <textarea
        v-model="text"
        rows="4"
        required
        aria-label="コメント"
        aria-describedby="count feedback"
        :aria-invalid="Boolean(validationError)"
        :readonly="sending"
        @input="clearFeedback"
      ></textarea>
      <div class="actions">
        <button type="submit" :disabled="sending || !text || Boolean(validationError)">
          {{ sending ? '送信中…' : '送信' }}
        </button>
        <span id="count">{{ length }} / {{ maxLength }}文字</span>
      </div>
      <p id="feedback" role="status" :class="{ success: sent }">
        {{ validationError || error || (sent ? '送信完了！' : '') }}
      </p>
    </form>
    <RouterLink to="/">トップに戻る</RouterLink>
  </main>
</template>

<style scoped lang="scss">
.panel {
  max-width: 29rem;
}

form {
  margin-block: var(--space);
  text-align: left;
}

textarea {
  box-sizing: border-box;
  width: 100%;
  resize: vertical;
  padding: 0.75rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  color: inherit;
  background: var(--panel-bg);
  font: inherit;
  line-height: 1.6;

  &[aria-invalid="true"] {
    border-color: var(--error);
  }
}

.actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space);
  margin-top: 0.5rem;
  font-size: 0.875rem;
}

button {
  border: 0;
  border-radius: var(--radius);
  padding: 0.75rem 1.75rem;
  background: var(--accent);
  color: var(--on-action);
  font-size: 1rem;
  font-weight: 700;
  cursor: pointer;

  &:disabled {
    opacity: 0.55;
    cursor: default;
  }
}

[role="status"] {
  min-height: 1.5em;
  margin: 0.5rem 0 0;
  color: var(--error);

  &.success {
    color: var(--accent);
  }
}
</style>
