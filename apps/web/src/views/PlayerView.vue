<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import type { Comment } from 'shared'
import DanmakuComment from '../components/DanmakuComment.vue'
import { useCommentSocket } from '../composables/useCommentSocket'

const comments = ref<Comment[]>([])
const connectionStatus = useCommentSocket(comment => comments.value.push(comment))
const occupied = computed(() => connectionStatus.value === '入室不可')
const player = ref<HTMLElement>()
const video = ref<HTMLVideoElement>()
const stream = shallowRef<MediaStream>()
const selecting = ref(false)
const fullscreen = ref(false)
const error = ref('')

function stopCapture() {
  selecting.value = false
  for (const track of stream.value?.getTracks() ?? []) {
    track.removeEventListener('ended', stopCapture)
    track.stop()
  }
  if (video.value) video.value.srcObject = null
  stream.value = undefined
}

async function toggleCapture() {
  if (selecting.value) return
  error.value = ''
  if (stream.value) {
    stopCapture()
    return
  }
  if (!navigator.mediaDevices?.getDisplayMedia) {
    error.value = '画面共有に対応したブラウザで、HTTPS または localhost から開いてください。'
    return
  }

  selecting.value = true
  try {
    const capture = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
    // 共有先を選んでいる間にプレイヤーを離れた場合も映像を解放する。
    if (!selecting.value || !video.value || !capture.active) {
      for (const track of capture.getTracks()) track.stop()
      return
    }
    stream.value = capture
    capture.getVideoTracks()[0].addEventListener('ended', stopCapture)
    video.value.srcObject = capture
    await video.value.play()
  } catch (cause) {
    if (!selecting.value) return
    stopCapture()
    error.value = cause instanceof DOMException && cause.name === 'NotAllowedError'
      ? '画面共有がキャンセルされたか、許可されませんでした。'
      : '画面収録を開始できませんでした。共有先を選び直してください。'
  } finally {
    selecting.value = false
  }
}

function syncFullscreen() {
  fullscreen.value = document.fullscreenElement === player.value
}

async function toggleFullscreen() {
  error.value = ''
  try {
    if (document.fullscreenElement === player.value) {
      await document.exitFullscreen()
    } else {
      await player.value?.requestFullscreen()
    }
  } catch {
    error.value = '全画面表示を切り替えられませんでした。'
  }
}

watch(occupied, (blocked) => {
  if (blocked) {
    stopCapture()
    comments.value = []
  }
})

onMounted(() => window.addEventListener('pagehide', stopCapture))
onBeforeUnmount(() => {
  window.removeEventListener('pagehide', stopCapture)
  stopCapture()
})

function removeComment(id: string) {
  comments.value = comments.value.filter(comment => comment.id !== id)
}
</script>

<template>
  <main v-if="occupied" class="panel">
    <h1>プレイヤー</h1>
    <p role="alert">ほかの人が入室中です！</p>
    <RouterLink to="/">トップに戻る</RouterLink>
  </main>
  <main v-else ref="player" class="player" aria-label="プレイヤー" @fullscreenchange="syncFullscreen">
    <video ref="video" autoplay muted playsinline aria-label="画面収録映像"></video>
    <DanmakuComment
      v-for="comment in comments"
      :key="comment.id"
      :text="comment.text"
      @end="removeComment(comment.id)"
    />
    <div class="controls">
      <button type="button" @click="toggleFullscreen">
        {{ fullscreen ? '全画面を終了' : '全画面' }}
      </button>
      <button type="button" :disabled="selecting" @click="toggleCapture">
        {{ selecting ? '選択中…' : stream ? '画面収録停止' : '画面収録開始' }}
      </button>
    </div>
    <div v-if="!stream" class="standby">
      <h1>1F ホール</h1>
      <p>「画面収録開始」から共有する画面を選んでください。</p>
      <RouterLink to="/">トップに戻る</RouterLink>
    </div>
    <div class="feedback">
      <p v-if="error" role="alert">{{ error }}</p>
      <span role="status">コメント配信：{{ connectionStatus }}</span>
    </div>
  </main>
</template>

<style scoped lang="scss">
.player {
  position: fixed;
  inset: 0;
  display: grid;
  grid-template-rows: auto 1fr;
  overflow: hidden;
  background: var(--player-bg);
  color: var(--on-action);
}

video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.controls {
  z-index: 2;
  display: flex;
  justify-content: space-between;
  gap: var(--space);
  padding: 1.25rem clamp(var(--space), 5vw, 2.5rem);

  button {
    padding: 0.625rem var(--space);
    border: 0;
    border-radius: var(--radius);
    background: var(--player-control);
    color: var(--on-action);
    font: inherit;
    cursor: pointer;

    &:disabled {
      color: var(--player-muted);
      cursor: wait;
    }
  }
}

.feedback {
  position: absolute;
  bottom: var(--space);
  right: var(--space);
  z-index: 2;
  max-width: calc(100% - 2 * var(--space));
  box-sizing: border-box;
  padding: 0.5rem var(--space);
  background: var(--player-control);
  border-radius: var(--radius);
  font-size: 0.875rem;
  pointer-events: none;

  p {
    margin: 0 0 0.5rem;
  }
}

.standby {
  z-index: 1;
  align-self: center;
  padding: var(--space);
  text-align: center;

  h1 {
    margin: 0;
    font-size: 1.5rem;
  }

  p {
    color: var(--player-muted);
  }

  a {
    color: inherit;
    text-underline-offset: 0.2em;
  }
}
</style>
