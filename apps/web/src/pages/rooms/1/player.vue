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
type DisplayWindow = Window & {
  documentPictureInPicture?: { requestWindow(options: { width: number; height: number }): Promise<Window> }
}
const pipApi = (window as DisplayWindow).documentPictureInPicture
const isFirefox = /Firefox\//.test(navigator.userAgent)
const usePopup = !pipApi && isFirefox
const canOpenPip = !!pipApi || usePopup
const { status: connectionStatus, admitted } = useCommentSocket(comment => {
  comments.value.push(comment)
  if (pip.value && stream.value) pipComments.value.push(comment)
})
const deniedReason = computed(() => {
  if (connectionStatus.value === '入室不可') return 'ほかの人が入室中です！'
  if (connectionStatus.value === '復帰期限切れ') return '登壇枠の復帰期限が切れました。もう一度入室してください。'
  return ''
})
const player = ref<HTMLElement>()
function shouldFocusSource(enabled: boolean, surface?: string) {
  return enabled && (surface === 'browser' || surface === 'window')
}

const capture = useScreenCapture((options, surface) => {
  if (wasFullscreen && !document.fullscreenElement && !shouldFocusSource(options.focusSource, surface)) {
    void enterFullscreen(wasAutoFullscreen)
  }
  // 共有先を選んだ直後に小窓を要求し、映像の再生待ちで操作の有効期限が切れるのを防ぐ。
  if (options.autoPip && !isFirefox) void openPip(true)
})
const { stream, video, selecting, error, captureWarning, stopCapture } = capture
const dialogCapture = { ...capture, startCapture }

async function startCapture() {
  if (selecting.value) return
  const previous = stream.value
  const request = capture.startCapture()
  // 共有先の選択を待つとポップアップがブロックされるため、クリック中に開く。
  if (isFirefox && selecting.value && capture.settings.value.autoPip && !pip.value) {
    const opened = await openPip(true)
    await request
    if (stream.value === previous && opened && pip.value === opened) closePip()
    return
  }
  await request
}
const fullscreen = ref(false)
const pipPromptDismissed = ref(false)
const confirmPlayerFullscreen = ref(false)
const returnHelpOpen = ref(false)
const returnHelpDismissed = ref(false)
const isMac = /Macintosh/.test(navigator.userAgent)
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

const sharedSurface = computed(() => stream.value?.getVideoTracks()[0]?.getSettings().displaySurface)
// 共有対象を取得できない場合も、画面全体の共有を考慮して映り込みを防ぐ。
const needsMirrorGuard = computed(() => !!stream.value && sharedSurface.value !== 'browser' && sharedSurface.value !== 'window')
const sharingTitle = computed(() => sharedSurface.value === 'monitor' ? '画面全体を共有中' : '画面を共有中')
const hideMirror = ref(false)
// 最大化した資料の下に露出するタスクバー領域だけ、元タブの映像から除く。
const mainVideoInset = computed(() => {
  if (!needsMirrorGuard.value || !pip.value || !fullscreen.value) return undefined
  // 全画面ウィンドウの上端を基準に、上部パネルの分を差し引く。
  if (!('availTop' in screen) || typeof screen.availTop !== 'number') return undefined
  const top = screen.availTop - window.screenY
  const bottom = screen.height - screen.availHeight - top
  return top >= 0 && bottom > 0 ? `inset(0 0 ${bottom}px)` : undefined
})

watch([stream, pip], ([current, popup], _, cleanup) => {
  // 共有先の選択直後はフォーカスがブラウザ側に残ることがあるため、案内から始める。
  hideMirror.value = needsMirrorGuard.value && !document.hidden
  if (!current || !needsMirrorGuard.value) return

  const events = new AbortController()
  const options = { signal: events.signal }
  let timer: number | undefined

  function showNotice() {
    window.clearTimeout(timer)
    hideMirror.value = !document.hidden
  }

  function checkFocus() {
    // 元タブと小窓の間でフォーカスが移る途中に映像を出さない。
    window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      hideMirror.value = !document.hidden && (document.hasFocus() || !!popup?.document.hasFocus())
    }, 150)
  }

  document.addEventListener('visibilitychange', showNotice, options)
  for (const target of [window, popup]) {
    target?.addEventListener('focus', showNotice, options)
    target?.addEventListener('blur', checkFocus, options)
  }
  cleanup(() => {
    events.abort()
    window.clearTimeout(timer)
  })
}, { flush: 'sync' })

const returnHelp = computed(() => {
  if (sharedSurface.value === 'window') {
    return isMac ? '⌘ + Tab で資料のアプリを選択' : 'Alt + Tab で資料のウィンドウを選択'
  }
  if (sharedSurface.value === 'browser') {
    return 'Chromeで Ctrl + Tab を押して資料のタブに切り替え'
  }
  return ''
})
watch([fullscreen, pip, stream], () => {
  returnHelpOpen.value = false
  returnHelpDismissed.value = false
})
const openingPip = ref(false)
const pipError = ref('')

function copyStyles(popup: Window) {
  for (const style of document.querySelectorAll('style, link[rel="stylesheet"]')) {
    const copy = style.cloneNode(true)
    popup.document.head.append(copy)
    // 開発時は元タブのスタイル変更を小窓にも反映する。
    if (import.meta.hot && style instanceof HTMLStyleElement) {
      const observer = new MutationObserver(() => { copy.textContent = style.textContent })
      observer.observe(style, { childList: true })
      popup.addEventListener('pagehide', () => observer.disconnect(), { once: true })
    }
  }
}

async function openPip(automatic = false) {
  if (pip.value || openingPip.value) return
  if (!canOpenPip || (!stream.value && !selecting.value)) return
  const current = stream.value
  openingPip.value = true
  pipError.value = ''
  try {
    const popup = pipApi
      ? await pipApi.requestWindow({ width: 640, height: 360 })
      : window.open('', '_blank', 'popup,width=640,height=360')
    if (!popup) throw new Error()
    if (!player.value || (!stream.value && !selecting.value)) return popup.close()
    pipPromptDismissed.value = false
    confirmPlayerFullscreen.value = false
    pip.value = popup
    popup.addEventListener('pagehide', () => {
      if (pip.value === popup) {
        pip.value = undefined
        pipComments.value = []
      }
    }, { once: true })
    popup.document.title = '【小窓】だんまくん'
    copyStyles(popup)
    if (usePopup && automatic) window.focus()
    return popup
  } catch {
    if (stream.value !== current) return
    closePip()
    if (!automatic) {
      minimized.value = false
      pipError.value = usePopup ? 'ポップアップを許可してから、もう一度小窓を開いてください。' : '小窓を開けませんでした。'
    }
  } finally {
    openingPip.value = false
  }
}

let autoFullscreen = false
let wasFullscreen = false
let wasAutoFullscreen = false
const fullscreenFallback = ref(false)

watch(selecting, active => {
  if (active) {
    wasFullscreen = !!player.value && document.fullscreenElement === player.value
    wasAutoFullscreen = autoFullscreen
    return
  }
  if (wasFullscreen && stream.value && !document.fullscreenElement) fullscreenFallback.value = true
  if (!stream.value) closePip()
}, { flush: 'sync' })

watch(stream, (current, previous) => {
  pipError.value = ''
  if (!current) {
    fullscreenFallback.value = false
    if (autoFullscreen && document.fullscreenElement === player.value) {
      void document.exitFullscreen().catch(() => { error.value = '全画面表示を終了できませんでした。' })
    }
    autoFullscreen = false
    closePip()
    minimized.value = false
    moved.value = false
  } else {
    const options = capture.applied.value
    minimized.value = options.autoMinimize
    if (!previous && !wasFullscreen && sharedSurface.value !== 'monitor' && options.autoFullscreen && !document.fullscreenElement) {
      if (shouldFocusSource(options.focusSource, sharedSurface.value)) {
        fullscreenFallback.value = true
      } else {
        void enterFullscreen(true)
      }
    }
  }
})

async function enterFullscreen(automatic: boolean) {
  const target = player.value
  if (!target) return
  try {
    await target.requestFullscreen()
    if (document.fullscreenElement !== target) return
    if (automatic && !stream.value && !selecting.value) {
      await document.exitFullscreen()
      return
    }
    autoFullscreen = automatic
  } catch {
    fullscreenFallback.value = !!stream.value || selecting.value
  }
}

function syncFullscreen() {
  fullscreen.value = document.fullscreenElement === player.value
  if (fullscreen.value) {
    fullscreenFallback.value = false
    confirmPlayerFullscreen.value = false
  } else autoFullscreen = false
}

function returnToPlayer() {
  window.focus()
  confirmPlayerFullscreen.value = true
  pipPromptDismissed.value = true
}

function finishFullscreenPrompt(accept: boolean) {
  confirmPlayerFullscreen.value = false
  if (accept && !document.fullscreenElement) void toggleFullscreen()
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
    <section v-if="hideMirror" class="sharing-notice" role="status">
      <strong>{{ sharingTitle }}</strong>
      <p>映り込みを防ぐため、映像を一時的に隠しています。</p>
      <p>発表資料のタブやアプリに切り替えると、映像が自動で再開します。</p>
      <small v-if="pip">小窓が映り込む場合は、別のモニターに移動してください。</small>
    </section>
    <Teleport v-if="pip" :to="pip.document.body">
      <div v-if="!stream" class="player pip">
        <p class="pip-notice"><strong>これは「だんまくん」の小窓です</strong><br>共有する画面を選ぶと、ここに映像とコメントが表示されます。</p>
      </div>
      <div v-else class="player pip">
        <video :class="{ concealed: hideMirror }" :srcObject="stream" autoplay muted playsinline
          disablepictureinpicture></video>
        <p v-if="hideMirror" class="pip-notice"><strong>だんまくんの小窓</strong><br>資料に切り替えると映像が再開します</p>
        <div class="pip-comments">
          <DanmakuComment v-for="comment in pipComments" :key="comment.id" :text="comment.text" :min-duration="4"
            @end="pipComments = pipComments.filter(item => item.id !== comment.id)" />
        </div>
        <p v-if="!hideMirror && !returnHelpOpen" class="resize-hint">これは「だんまくん」の小窓です。<br>端をドラッグして大きさを変えられます。</p>
        <div v-if="fullscreen && returnHelp && !returnHelpDismissed" class="fullscreen-prompt return-help" role="group"
          aria-label="資料への戻り方">
          <XpButton v-if="!returnHelpOpen" @click="returnHelpOpen = true">資料への戻り方</XpButton>
          <strong v-else role="status">{{ returnHelp }}</strong>
          <XpButton @click="returnHelpDismissed = true">閉じる</XpButton>
        </div>
        <div v-if="!hideMirror && !fullscreen && !pipPromptDismissed" class="fullscreen-prompt" role="group"
          aria-label="登壇者画面の全画面表示">
          <span>全画面表示にするには、登壇者画面に戻ってください。</span>
          <XpButton @click="returnToPlayer">登壇者画面に戻る</XpButton>
          <XpButton @click="pipPromptDismissed = true">今はしない</XpButton>
        </div>
      </div>
    </Teleport>
    <video ref="video" :class="{ concealed: hideMirror }" :style="{ clipPath: mainVideoInset }" autoplay muted
      playsinline :disablePictureInPicture="!!pipApi" aria-label="画面収録映像" @dblclick="toggleFullscreen"></video>
    <DanmakuComment v-for="comment in comments" :key="comment.id" :text="comment.text"
      @end="removeComment(comment.id)" />
    <XpWindow ref="controls" :title="minimized ? '発表中' : '登壇場'" class="controls" :style="panelStyle"
      :class="{ sharing: stream, moved: panelStyle, minimized }" closable @close="$router.push('/')">
      <template #controls>
        <XpButton v-if="minimized && fullscreenFallback" class="display-action" @click="toggleFullscreen">全画面</XpButton>
        <XpButton v-if="minimized && stream && capture.applied.value.autoPip && canOpenPip && !pip && !openingPip"
          class="display-action" @click="openPip()">小窓で表示</XpButton>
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
        <p v-if="capture.settings.value.autoMinimize">収録が始まると操作パネルは自動で最小化されます。</p>
      </template>
      <p v-if="pipError" role="alert">{{ pipError }}</p>
      <p v-if="pip" class="pip-hint">配信先では「だんまくんタブ本体」を共有してください。<template
          v-if="needsMirrorGuard">小窓が繰り返し映る場合は、別のモニターに移動してください。(firefoxの場合は縮小化できます)</template></p>
      <p v-else-if="stream && canOpenPip && !openingPip" class="pip-hint">「小窓で表示」を押すと、コメント付きの映像が開きます。</p>
      <div class="actions">
        <CaptureSettingsDialog :capture="dialogCapture" presenter />
        <XpButton v-if="stream && canOpenPip" :disabled="openingPip" @click="pip ? closePip() : openPip()">{{ pip ?
          '小窓を閉じる'
          :
          '小窓で表示' }}</XpButton>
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
    <XpConfirmDialog v-if="pip && stream && confirmPlayerFullscreen" title="登壇者画面" confirm-label="全画面にする"
      @confirm="finishFullscreenPrompt(true)" @cancel="finishFullscreenPrompt(false)">
      <p>この画面を全画面表示にしますか？</p>
    </XpConfirmDialog>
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

.concealed {
  visibility: hidden;
}

.sharing-notice,
.pip-notice {
  color: white;
  text-align: center;
  text-wrap: balance;
  padding: 1rem;
  font-size: clamp(16px, 1.6vw, 24px);
}

.sharing-notice strong {
  font-size: clamp(24px, 4vw, 56px);
}

.pip-notice {
  margin: 0;
  padding: 0.25rem;
  font-size: clamp(11px, 4vmin, 18px);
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

.fullscreen-prompt {
  position: absolute;
  top: 4px;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: calc(100% - 8px);
  box-sizing: border-box;
  padding: 6px;
  background: rgb(0 0 0 / 85%);
  color: white;
  border-radius: 4px;
  font-size: 13px;

  button {
    flex-shrink: 0;
    font-size: 12px;
  }

  @media (max-width: 460px),
  (max-height: 110px) {
    span {
      display: none;
    }

    flex-wrap: wrap;
    justify-content: center;
    gap: 2px;
    font-size: 11px;
    padding: 3px;
  }
}

.return-help {
  flex-wrap: wrap;
  justify-content: center;
  text-align: center;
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
  to {
    opacity: 0;
    visibility: hidden;
  }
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

    .display-action {
      width: auto;
      padding-inline: 0.4rem;
      white-space: nowrap;
    }

    &:has(.display-action),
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
