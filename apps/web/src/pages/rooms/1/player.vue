<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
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
import { useScreenCapture } from '../../../composables/useScreenCapture'
import CaptureSettingsDialog from '../../../components/CaptureSettingsDialog.vue'

const comments = ref<Comment[]>([])
const emit = defineEmits<{ reauth: []; closed: []; kicked: [] }>()
const pipComments = ref<Comment[]>([])
const pip = shallowRef<Window>()
const pipApi = (window as Window & {
  documentPictureInPicture?: { requestWindow(options: { width: number; height: number }): Promise<Window> }
}).documentPictureInPicture
const { status: connectionStatus, admitted } = useCommentSocket(comment => {
  comments.value.push(comment)
  if (pip.value) pipComments.value.push(comment)
})
const deniedReason = computed(() => {
  if (connectionStatus.value === '入室不可') return 'ほかの人が入室中です！'
  if (connectionStatus.value === '復帰期限切れ') return '登壇枠の復帰期限が切れました。もう一度入室してください。'
  return ''
})
const player = ref<HTMLElement>()
const capture = useScreenCapture()
const { stream, video, selecting, error, captureWarning, startCapture, stopCapture } = capture
const fullscreen = ref(false)
const controls = ref<InstanceType<typeof XpWindow>>()
const panel = computed<HTMLElement | undefined>(() => controls.value?.$el)
const minimized = ref(false)
watch(captureWarning, message => {
  if (message) minimized.value = false
})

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

function closePip() {
  const popup = pip.value
  pip.value = undefined
  pipComments.value = []
  popup?.close()
}

const capturingScreen = computed(() => stream.value?.getVideoTracks()[0]?.getSettings().displaySurface === 'monitor')
const openingPip = ref(false)
const pipError = ref('')

async function openPip(automatic = false) {
  if (pip.value || openingPip.value) return
  if (!pipApi || !stream.value) return
  const current = stream.value
  openingPip.value = true
  pipError.value = ''
  try {
    const popup = await pipApi.requestWindow({ width: 640, height: 360 })
    if (stream.value !== current || !player.value) return popup.close()
    pip.value = popup
    popup.addEventListener('pagehide', () => {
      if (pip.value === popup) {
        pip.value = undefined
        pipComments.value = []
      }
    }, { once: true })
    popup.document.title = 'だんまくん'
    for (const style of document.querySelectorAll('style, link[rel="stylesheet"]')) {
      const copy = style.cloneNode(true)
      popup.document.head.append(copy)
      // 開発中にスタイルが更新されたら、開いたままの小窓にも反映する。
      if (import.meta.hot && style instanceof HTMLStyleElement) {
        const observer = new MutationObserver(() => { copy.textContent = style.textContent })
        observer.observe(style, { childList: true })
        popup.addEventListener('pagehide', () => observer.disconnect(), { once: true })
      }
    }
  } catch {
    if (stream.value !== current) return
    closePip()
    if (!automatic) {
      minimized.value = false
      pipError.value = '小窓を開けませんでした。'
    }
  } finally {
    openingPip.value = false
  }
}

watch(stream, current => {
  pipError.value = ''
  if (!current) {
    closePip()
    minimized.value = false
    moved.value = false
  } else {
    minimized.value = true
    void openPip(true)
  }
})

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
  closePip()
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

onBeforeUnmount(endPresentation)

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
    <Teleport v-if="pip" :to="pip.document.body">
      <div class="player pip">
        <video :srcObject="stream" autoplay muted playsinline disablepictureinpicture></video>
        <div class="pip-comments">
          <DanmakuComment v-for="comment in pipComments" :key="comment.id" :text="comment.text"
            :min-duration="4" @end="pipComments = pipComments.filter(item => item.id !== comment.id)" />
        </div>
        <p class="resize-hint">このウィンドウは小さくできます。<br>端をドラッグして小さくしてね。</p>
      </div>
    </Teleport>
    <video ref="video" autoplay muted playsinline :disablePictureInPicture="!!pipApi" aria-label="画面収録映像" @dblclick="toggleFullscreen"></video>
    <DanmakuComment v-for="comment in comments" :key="comment.id" :text="comment.text"
      @end="removeComment(comment.id)" />
    <XpWindow ref="controls" :title="minimized ? '発表中' : '登壇場'" class="controls" :style="panelStyle"
      :class="{ sharing: stream, moved: panelStyle, minimized }" closable @close="$router.push('/')">
      <template #controls>
        <XpButton v-if="minimized && stream && pipApi && !pip && !openingPip" class="open-pip"
          @click="openPip()">小窓で表示</XpButton>
        <small v-if="!minimized" class="exit">最小化→</small>
        <XpButton :aria-label="minimized ? 'Restore' : 'Minimize'" :title="minimized ? '操作パネルを元に戻す' : '操作パネルを最小化'"
          @click="minimized = !minimized" />
        <XpButton v-if="!minimized" :aria-label="fullscreen ? 'Restore' : 'Maximize'"
          :title="fullscreen ? '全画面を終了' : '全画面'" @click="toggleFullscreen" />
        <small v-if="!minimized" class="exit">退出する→</small>
      </template>
      <p v-if="captureWarning" role="alert">{{ captureWarning }}</p>
      <template v-else-if="!stream">
        <p>「画面収録開始」から共有する画面を選んでください。（このウィンドウは動かせます）</p>
        <p>収録が始まると操作パネルは自動で最小化されます。</p>
      </template>
      <p v-if="pipError" role="alert">{{ pipError }}</p>
      <p v-if="pip" class="pip-hint">配信先では「だんまくん」の小窓を共有してください。<template v-if="capturingScreen">小窓が繰り返し映る場合は、別のモニターに移動してください。</template></p>
      <p v-else-if="stream && pipApi && !openingPip" class="pip-hint">「小窓で表示」を押すと、コメント付きの映像が開きます。</p>
      <div class="actions">
        <CaptureSettingsDialog :capture="capture" />
        <XpButton v-if="stream && pipApi" :disabled="openingPip" @click="pip ? closePip() : openPip()">{{ pip ? '小窓を閉じる' : '小窓で表示' }}</XpButton>
        <XpButton @click="toggleFullscreen">
          {{ fullscreen ? '全画面を終了' : '全画面' }}
        </XpButton>
        <XpButton v-if="stream" :disabled="selecting" @click="stopCapture">画面収録停止</XpButton>
        <XpButton :disabled="selecting" @click="startCapture">
          {{ selecting ? '選択中…' : stream || captureWarning ? '再共有' : '画面収録開始' }}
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

.pip {
  background: black;
}

.pip-comments {
  position: absolute;
  inset: 0;
  container-type: size;
  z-index: 1;
  pointer-events: none;
  // 小窓を横長に縮めた場合も、文字と縁取りを表示領域に収める。
  --danmaku-size: min(clamp(12px, 6cqw, 4rem), 25cqh);
  --danmaku-travel: 100cqw;
  --danmaku-stroke: min(4px, 0.15em);
}

.resize-hint {
  position: absolute;
  bottom: 5%;
  margin: 0;
  padding: 0.5em 1em;
  border-radius: 4px;
  background: rgb(0 0 0 / 80%);
  color: white;
  font-size: clamp(12px, 3vw, 16px);
  line-height: 1.5;
  text-align: center;
  pointer-events: none;
  animation: hide-hint 0.3s 5s forwards;
}

@keyframes hide-hint {
  to { opacity: 0; visibility: hidden; }
}

.pip-hint {
  max-width: 26rem;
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
    min-width: 9rem;
    width: max-content;
    opacity: 0.4;

    .open-pip {
      width: auto;
      padding-inline: 0.4rem;
      white-space: nowrap;
    }

    &:has(.open-pip),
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
