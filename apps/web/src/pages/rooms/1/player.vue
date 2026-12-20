<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { useDraggable, useElementSize, useWindowSize } from '@vueuse/core'
import type { Comment } from 'shared'
import DanmakuComment from '../../../components/DanmakuComment.vue'
import XpButton from '../../../components/xp/XpButton.vue'
import XpConfirmDialog from '../../../components/xp/XpConfirmDialog.vue'
import XpDialog from '../../../components/xp/XpDialog.vue'
import XpStatusBar from '../../../components/xp/XpStatusBar.vue'
import XpWindow from '../../../components/xp/XpWindow.vue'
import { useCommentSocket } from '../../../composables/useCommentSocket'

const comments = ref<Comment[]>([])
const emit = defineEmits<{ reauth: []; closed: []; kicked: [] }>()
const { status: connectionStatus, admitted } = useCommentSocket(comment => comments.value.push(comment))
const deniedReason = computed(() => {
  if (connectionStatus.value === '入室不可') return 'ほかの人が入室中です！'
  if (connectionStatus.value === '復帰期限切れ') return '登壇枠の復帰期限が切れました。もう一度入室してください。'
  return ''
})
const player = ref<HTMLElement>()
const video = ref<HTMLVideoElement>()
const stream = shallowRef<MediaStream>()
const selecting = ref(false)
const fullscreen = ref(false)
const error = ref('')
const controls = ref<InstanceType<typeof XpWindow>>()
const panel = computed<HTMLElement | undefined>(() => controls.value?.$el)
const minimized = ref(false)
const moved = ref(false)
const viewport = useWindowSize()
const size = useElementSize(panel, undefined, { box: 'border-box' })
const { x, y } = useDraggable(panel, {
  handle: () => panel.value?.querySelector<HTMLElement>('.title-bar'),
  preventDefault: true,
  onStart(_, event) {
    if ((event.target as Element).closest('button')) return false
    panel.value?.setPointerCapture(event.pointerId)
  },
  onMove() {
    moved.value = true
  },
})

// 全画面の解除や最小化からの復帰時にも、操作パネルを画面内に収める。
const panelStyle = computed(() => {
  if (!moved.value) return
  return {
    left: Math.max(0, Math.min(x.value, viewport.width.value - size.width.value)) + 'px',
    top: Math.max(0, Math.min(y.value, viewport.height.value - size.height.value)) + 'px',
  }
})

const confirmExit = shallowRef<(leave: boolean) => void>()

onBeforeRouteLeave(() => {
  if (!admitted.value) return true
  return new Promise<boolean>((resolve) => {
    confirmExit.value?.(false)
    confirmExit.value = resolve
  })
})

function finishExit(leave: boolean) {
  confirmExit.value?.(leave)
  confirmExit.value = undefined
}

function stopCapture() {
  minimized.value = false
  moved.value = false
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
    // 共有先を選んでいる間に登壇者を離れた場合も映像を解放する。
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

function endPresentation() {
  finishExit(false)
  stopCapture()
  comments.value = []
  if (player.value && document.fullscreenElement === player.value) {
    void document.exitFullscreen().catch(() => {
      // 画面の破棄時にブラウザ側ですでに解除された場合は何もしない。
    })
  }
}

watch(connectionStatus, value => {
  const reauth = value === '再入場が必要' || value === '入場が必要'
  if (!reauth && !deniedReason.value && value !== '開催終了' && value !== '強制退室') return
  endPresentation()
  if (reauth) emit('reauth')
  if (value === '開催終了') emit('closed')
  if (value === '強制退室') emit('kicked')
}, { flush: 'sync' })

onMounted(() => window.addEventListener('pagehide', stopCapture))
onBeforeUnmount(() => {
  window.removeEventListener('pagehide', stopCapture)
  endPresentation()
})

function removeComment(id: string) {
  comments.value = comments.value.filter(comment => comment.id !== id)
}
</script>

<template>
  <XpDialog v-if="deniedReason" title="発表場(登壇者)" confirm-label="トップに戻る" @close="$router.push('/')">
    <p role="alert">{{ deniedReason }}</p>
  </XpDialog>

  <main v-else-if="!admitted" class="desktop">
    <XpWindow title="発表場" closable @close="$router.push('/')">
      <p id="entry-status" role="status">
        {{ connectionStatus === '再接続中' ? '再接続しています…' : '入室できるか確認しています…' }}
      </p>
      <progress aria-labelledby="entry-status"></progress>
      <div class="window-actions">
        <XpButton @click="$router.push('/')">キャンセル</XpButton>
      </div>
    </XpWindow>
  </main>

  <main v-else ref="player" class="player" aria-label="登壇者" @fullscreenchange="syncFullscreen">
    <video ref="video" autoplay muted playsinline aria-label="画面収録映像" @dblclick="toggleFullscreen"></video>
    <DanmakuComment v-for="comment in comments" :key="comment.id" :text="comment.text"
      @end="removeComment(comment.id)" />
    <XpWindow ref="controls" :title="minimized ? '発表中' : '登壇場'" class="controls" :style="panelStyle"
      :class="{ sharing: stream, moved: panelStyle, minimized }" closable @close="$router.push('/')">
      <template #controls>
        <small v-if="!minimized" class="exit">最小化→</small>
        <XpButton :aria-label="minimized ? 'Restore' : 'Minimize'" :title="minimized ? '操作パネルを元に戻す' : '操作パネルを最小化'"
          @click="minimized = !minimized" />
        <XpButton v-if="!minimized" :aria-label="fullscreen ? 'Restore' : 'Maximize'"
          :title="fullscreen ? '全画面を終了' : '全画面'" @click="toggleFullscreen" />
        <small v-if="!minimized" class="exit">退出する→</small>
      </template>
      <p v-if="!stream">「画面収録開始」から共有する画面を選んでください。（このウィンドウは動かせます）</p>
      <p v-if="!stream">なお、<a href="#" @click.prevent="minimized = !minimized">最小化ボタンで最小化し、発表することをおすすめします</a>。</p>
      <div class="actions">
        <XpButton @click="toggleFullscreen">
          {{ fullscreen ? '全画面を終了' : '全画面' }}
        </XpButton>
        <XpButton :disabled="selecting" @click="toggleCapture">
          {{ selecting ? '選択中…' : stream ? '画面収録停止' : '画面収録開始' }}
        </XpButton>
      </div>
      <template #status>
        <XpStatusBar>コメント配信：{{ connectionStatus }}</XpStatusBar>
      </template>
    </XpWindow>
    <XpDialog v-if="error" title="登壇者" @close="error = ''">
      <p role="alert">{{ error }}</p>
    </XpDialog>
    <XpConfirmDialog v-if="confirmExit" title="退出の確認" confirm-label="退出する" @confirm="finishExit(true)"
      @cancel="finishExit(false)">
      <p>発表場から退出しますか？</p>
      <p v-if="stream">退出すると画面共有も終了します。</p>
    </XpConfirmDialog>
  </main>
</template>

<style scoped lang="scss">
progress {
  width: 100%;
}

.player {
  position: fixed;
  inset: 0;
  display: grid;
  place-items: center;
  overflow: hidden;
  background: var(--xp-success);
}

video {
  position: absolute;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.controls {
  z-index: 2;
  width: min(27rem, 100% - 2 * var(--xp-space));

  &.sharing {
    --xp-space: 0.5rem;
    place-self: start end;
    margin: var(--xp-space);
    width: max-content;
    max-width: calc(100% - 2 * var(--xp-space));
  }

  & :deep(.title-bar) {
    cursor: grab;
    touch-action: none;
    user-select: none;

    &:active {
      cursor: grabbing;
    }
  }

  &.moved {
    position: absolute;
    place-self: start;
    margin: 0;
  }

  &.minimized {
    width: 9rem;
    opacity: 0.4;

    &:hover,
    &:has(:focus-visible) {
      opacity: 1;
    }

    :deep(.window-body),
    :deep(.status-bar) {
      display: none;
    }
  }
}

.exit {
  margin-left: var(--xp-space);
  color: var(--xp-text-secondary);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.5rem;
}
</style>
