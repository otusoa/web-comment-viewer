<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { useHead } from '@unhead/vue'
import { useDraggable, useElementSize, useWindowSize } from '@vueuse/core'
import type { Comment } from 'shared'
import DanmakuComment from './DanmakuComment.vue'
import XpButton from './xp/XpButton.vue'
import XpConfirmDialog from './xp/XpConfirmDialog.vue'
import XpDialog from './xp/XpDialog.vue'
import XpStatusBar from './xp/XpStatusBar.vue'
import XpWindow from './xp/XpWindow.vue'
import { useCommentSocket } from '../composables/useCommentSocket'
import { useScreenCapture } from '../composables/useScreenCapture'
import CaptureSettingsDialog from './CaptureSettingsDialog.vue'
import PracticePanel from './PracticePanel.vue'

const { practice = false } = defineProps<{ practice?: boolean }>()
const playerTitle = practice ? '【練習】だんまくん 登壇者画面' : '【登壇】だんまくん 登壇者画面'
useHead({ title: playerTitle })
const step = ref<'method' | 'source' | 'preview' | 'output' | 'done'>('method')
const online = ref(true)
const guided = computed(() => step.value !== 'done')
const showReturn = ref(false)
function finishGuide() {
  showReturn.value = step.value === 'output' && !!stream.value
  step.value = 'done'
  minimized.value = !!stream.value && capture.applied.value.autoMinimize
}

const comments = ref<Comment[]>([])
const emit = defineEmits<{ reauth: []; closed: []; kicked: [] }>()
const pipComments = ref<Comment[]>([])
const pip = shallowRef<Window>()
const pipVideo = ref<HTMLVideoElement>()
const diagnosticVideoRefs = { pipVideo }
const pipMode = ref<'standard' | 'experimental'>('standard')
type DisplayWindow = Window & {
  documentPictureInPicture?: { requestWindow(options: { width: number; height: number }): Promise<Window> }
}
const pipApi = (window as DisplayWindow).documentPictureInPicture
const isFirefox = /Firefox\//.test(navigator.userAgent)
const usePopup = !pipApi && isFirefox
const canOpenPip = !!pipApi || usePopup
const steps = [
  { id: 'method', label: '発表方法' },
  { id: 'source', label: '資料選択' },
  ...(canOpenPip ? [{ id: 'preview', label: '小窓確認' }] : []),
  { id: 'output', label: '画面共有' },
]
const stepIndex = computed(() => steps.findIndex(item => item.id === step.value))
function displayComment(comment: Comment) {
  comments.value.push(comment)
  if (pip.value && stream.value) pipComments.value.push(comment)
}
let sampleId = 0
function practiceComment(text: string) {
  displayComment({ id: String(++sampleId), text, createdAt: new Date().toISOString() })
}

// 練習では入退室や再接続のイベントも登録しない。
const { status: connectionStatus, admitted } = practice
  ? { status: ref('練習中'), admitted: ref(true) }
  : useCommentSocket(displayComment)
const deniedReason = computed(() => {
  if (connectionStatus.value === '入室不可') return 'ほかの人が入室中です！'
  if (connectionStatus.value === '復帰期限切れ') return '登壇枠の復帰期限が切れました。もう一度入室してください。'
  return ''
})
const player = ref<HTMLElement>()
function shouldFocusSource(enabled: boolean, surface?: string) {
  return enabled && (surface === 'browser' || surface === 'window')
}

const capture = useScreenCapture((options, surface, sourceWindow) => {
  if (wasFullscreen && !document.fullscreenElement && !shouldFocusSource(options.focusSource, surface)) {
    void enterFullscreen(wasAutoFullscreen)
  }
  // 共有先を選んだ直後に小窓を要求し、映像の再生待ちで操作の有効期限が切れるのを防ぐ。
  if (sourceWindow === window && options.autoPip && !isFirefox) void openPip(true)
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
    if ((event.target as Element).closest('button, a')) return false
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
    top: `max(var(--banner-height, 0px), ${Math.min(y.value, viewport.height.value - size.height.value)}px)`,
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
  if (popup) capture.cancelPendingCapture(popup)
  pip.value = undefined
  pipMode.value = 'standard'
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
    return isMac ? 'Control + Tab で資料のタブに切り替え' : 'Ctrl + Tab で資料のタブに切り替え'
  }
  return ''
})
watch(showReturn, (visible, _, cleanup) => {
  if (!visible) return
  const dismiss = () => { showReturn.value = false }
  window.addEventListener('blur', dismiss)
  document.addEventListener('visibilitychange', dismiss)
  const timer = window.setTimeout(dismiss, 10000)
  cleanup(() => {
    window.removeEventListener('blur', dismiss)
    document.removeEventListener('visibilitychange', dismiss)
    window.clearTimeout(timer)
  })
})
watch(guided, active => {
  if (active) showReturn.value = false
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

async function openPip(automatic = false, experimental = false) {
  if (pip.value) {
    if (experimental && practice && pipApi) pipMode.value = 'experimental'
    return pip.value
  }
  if (openingPip.value) return
  if (experimental && (!practice || !pipApi)) return
  if (!canOpenPip || (!stream.value && !selecting.value && !experimental)) return
  const current = stream.value
  openingPip.value = true
  pipError.value = ''
  try {
    const popup = pipApi
      ? await pipApi.requestWindow({ width: 640, height: 360 })
      : window.open('', '_blank', 'popup,width=640,height=360')
    if (!popup) throw new Error()
    if (!player.value || (!stream.value && !selecting.value && !experimental)) return popup.close()
    pipPromptDismissed.value = false
    confirmPlayerFullscreen.value = false
    pipMode.value = experimental ? 'experimental' : 'standard'
    pip.value = popup
    popup.addEventListener('pagehide', () => {
      if (pip.value === popup) {
        capture.cancelPendingCapture(popup)
        pip.value = undefined
        pipMode.value = 'standard'
        pipComments.value = []
      }
    }, { once: true })
    popup.document.title = '【共有しない】確認用の小窓｜だんまくん'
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

function openExperimentalPip() {
  void openPip(false, true)
}

function startExperimentalCapture() {
  const popup = pip.value
  if (!popup || pipMode.value !== 'experimental' || selecting.value) return
  error.value = ''
  void capture.startCapture(popup)
}

const pipCaptureAvailable = computed(() => !!pip.value?.navigator.mediaDevices?.getDisplayMedia)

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
  if (!stream.value && pipMode.value !== 'experimental') closePip()
}, { flush: 'sync' })

watch(stream, (current, previous) => {
  showReturn.value = false
  pipError.value = ''
  if (!current) {
    if (guided.value) step.value = 'source'
    fullscreenFallback.value = false
    if (autoFullscreen && document.fullscreenElement === player.value) {
      void document.exitFullscreen().catch(() => { error.value = '全画面表示を終了できませんでした。' })
    }
    autoFullscreen = false
    if (pipMode.value !== 'experimental') closePip()
    minimized.value = false
    moved.value = false
  } else {
    const options = capture.applied.value
    if (guided.value) step.value = canOpenPip ? 'preview' : 'output'
    minimized.value = !guided.value && options.autoMinimize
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

  <main v-else ref="player" class="player" :class="{ marked: step === 'output' }" aria-label="登壇者"
    @fullscreenchange="syncFullscreen">
    <div v-if="step === 'output'" class="share-banner">
      ✓ {{ practice ? '練習｜本番で選ぶのはこの画面' : online ? 'この画面を共有してください' : 'この画面を会場に映してください' }}
    </div>
    <section v-if="showReturn" class="return-notice" role="status">
      <strong>発表資料に戻りましょう</strong>
      <p>{{ returnHelp || (isMac ? '⌘ + Tab' : 'Alt + Tab') + ' で資料のアプリを選択' }}</p>
      <p v-if="needsMirrorGuard">資料のタブやアプリに切り替えると映像が再開します。</p>
      <p v-if="pip">確認用の小窓は開いたままにしてください。</p>
      <XpButton @click="showReturn = false">閉じる</XpButton>
    </section>
    <section v-else-if="hideMirror" class="sharing-notice" role="status">
      <strong>{{ sharingTitle }}</strong>
      <p>映り込みを防ぐため、映像を一時的に隠しています。</p>
      <p>発表資料のタブやアプリに切り替えると、映像が自動で再開します。</p>
      <small v-if="pip">小窓が映り込む場合は、別のモニターに移動してください。</small>
    </section>
    <Teleport v-if="pip" :to="pip.document.body">
      <div v-if="pipMode !== 'experimental'" class="pip-label" :class="{ preparing: guided }">確認用の小窓｜共有しない</div>
      <div v-if="!stream" class="player pip">
        <template v-if="pipMode === 'experimental'">
          <p class="pip-notice">
            <strong>実験的な小窓からの画面収録</strong><br>
            小窓内のボタンから画面を選択してください。
          </p>
          <p v-if="!pipCaptureAvailable" class="pip-notice" role="alert">
            この小窓から画面収録を開始できません。元の画面に戻り、従来の「画面収録開始」を利用してください。
          </p>
          <p v-if="error" class="pip-notice" role="alert">{{ error }}</p>
          <XpButton v-if="pipCaptureAvailable" icon="screen" :disabled="selecting" @click="startExperimentalCapture">
            {{ selecting ? '画面選択中…' : 'この小窓から画面収録を開始' }}
          </XpButton>
        </template>
        <p v-else class="pip-notice">
          <strong>これは「だんまくん」の小窓です</strong><br>共有する画面を選ぶと、ここに映像とコメントが表示されます。
        </p>
      </div>
      <div v-else class="player pip">
        <video ref="pipVideo" :class="{ concealed: hideMirror }" :srcObject="stream" autoplay muted playsinline
          disablepictureinpicture></video>
        <p v-if="hideMirror" class="pip-notice"><strong>だんまくんの小窓</strong><br>資料に切り替えると映像が再開します</p>
        <div class="pip-comments">
          <DanmakuComment v-for="comment in pipComments" :key="comment.id" :text="comment.text" :min-duration="4"
            @end="pipComments = pipComments.filter(item => item.id !== comment.id)" />
        </div>
        <p v-if="!hideMirror && !returnHelpOpen" class="resize-hint">映像の停止を防ぐため、小窓は開いたままにします。<br>端をドラッグして縮められます。</p>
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
    <XpWindow ref="controls" :title="(practice ? '【練習】' : '') + (guided ? '登壇準備' : minimized ? '発表中' : '登壇者画面')"
      class="controls" :style="panelStyle" :class="{ sharing: stream, guided, moved: panelStyle, minimized }" closable
      @close="$router.push('/')">
      <template #controls>
        <XpButton v-if="minimized && fullscreenFallback" class="display-action" @click="toggleFullscreen">全画面</XpButton>
        <XpButton v-if="minimized && stream && capture.applied.value.autoPip && canOpenPip && !pip && !openingPip"
          class="display-action" @click="openPip()">小窓で表示</XpButton>
        <a class="wiki-help"
          href="https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/55m75aoh6icf5zcr44gr-j9Oxigy35F"
          target="_blank" rel="noopener noreferrer" title="登壇者向けWikiを別タブで開く" aria-label="登壇者向けWikiを別タブで開く">?</a>
        <small v-if="!minimized" class="exit">最小化→</small>
        <XpButton :aria-label="minimized ? 'Restore' : 'Minimize'" :title="minimized ? '操作パネルを元に戻す' : '操作パネルを最小化'"
          @click="minimized = !minimized" />
        <XpButton v-if="!minimized" :aria-label="fullscreen ? 'Restore' : 'Maximize'"
          :title="fullscreen ? '全画面を終了' : '全画面'" @click="toggleFullscreen" />
        <small v-if="!minimized" class="exit">退出する→</small>
      </template>
      <p v-if="captureWarning" role="alert">{{ captureWarning }}</p>
      <div v-if="guided" class="guide">
        <div class="step-track" aria-label="登壇準備の進捗">
          <span v-for="(item, index) in steps" :key="item.id" :aria-current="index === stepIndex ? 'step' : undefined">
            {{ index < stepIndex ? '✓' : index + 1 }} {{ item.label }} </span>
        </div>
        <div class="step-progress">
          <progress aria-label="登壇準備" :value="stepIndex + 1" :max="steps.length" />
          <b>{{ stepIndex + 1 }}/{{ steps.length }}</b>
        </div>
        <template v-if="step === 'method'">
          <h2>1　発表方法を選んでください</h2>
          <input id="online" v-model="online" type="radio" name="method" :value="true"><label
            for="online">オンライン（Zoom・Slackなど）</label><br>
          <input id="venue" v-model="online" type="radio" name="method" :value="false"><label
            for="venue">会場のスクリーンに映す</label>
          <p v-if="practice">登壇枠を使わず、本番と同じ操作を試せます。</p>
        </template>
        <template v-else-if="step === 'source'">
          <h2>2　発表資料を選んでください</h2>
          <p>資料を開き、最小化せずに選択してください。</p>
          <ul>
            <li>ブラウザタブ … Webサイトやスライド</li>
            <li>ウィンドウ … PowerPointやVS Code</li>
            <li>画面全体 … 複数アプリの実演（通知も映ります）</li>
          </ul>
          <p>映像は保存されません。選択後に資料に移ったら、この画面に戻って準備を続けてください。</p>
        </template>
        <template v-else-if="step === 'preview'">
          <h2>3　確認用の小窓でコメントを見る</h2>
          <p v-if="pip">映像が止まりにくくなるよう、小窓は閉じずに端をドラッグして縮めてください。</p>
          <p v-else>「小窓で表示」で手元でもコメントを確認できます。開けない場合も次へ進めます。</p>
          <p v-if="needsMirrorGuard">資料に戻ると映像が再開します。小窓が映り込む場合は別のモニターに移してください。</p>
        </template>
        <template v-else>
          <h2>{{ canOpenPip ? 4 : 3 }}　{{ online ? '会議アプリで画面を共有' : '会場のスクリーンに映す' }}</h2>
          <p v-if="practice" class="practice-note">練習では共有不要です。共有すると練習の様子も映ります。</p>
          <template v-if="online">
            <p>ZoomやSlackの「画面共有」で、<strong>緑の帯</strong>がある次のタブまたはウィンドウを選びます。</p>
            <p v-if="isMac" class="macos-share-note">
              <strong>macOSをご利用の方へ</strong><br>
              フルスクリーンにすると、画面共有の対象に登壇画面が表示されなくなる場合があります。<br>
              その場合は、Option（⌥）キーを押しながらウィンドウ左上の緑色のボタンをクリックしてください。
            </p>
          </template>
          <p v-else>この登壇者画面を会場のスクリーンに移し、<strong>{{ fullscreen ? '全画面のままにします。' : '下の「全画面」を押します。' }}</strong></p>
          <div class="output-target">
            <div class="sample" aria-hidden="true">
              <span>発表資料</span><b>なるほど！</b>
            </div>
            <div>
              <strong>{{ playerTitle }}</strong>
              <div>資料とコメントが重なる画面</div>
            </div>
          </div>
          <p v-if="online" class="avoid">
            <template v-if="pip">同じ名前が並んだら、赤い帯のある「確認用の小窓」は選ばないでください。</template>
            元の資料やデスクトップ全体も選ばないでください。
          </p>
          <p v-if="online && sharedSurface === 'browser'">ウィンドウ単位で共有する場合は、資料のタブを別ウィンドウに分けてください。</p>
          <p v-if="pip">小窓は手元の確認用です。閉じずに小さくしておきます。</p>
          <strong>{{ practice ? 'コメントの見え方を練習' : '「準備完了」で案内を閉じたら' }}</strong>
          <ol>
            <li v-if="practice">コメントの自動再生をオンにした状態で「準備完了」を押します。</li>
            <li>元の資料に戻り、スライドを1枚進めます。<span v-if="needsMirrorGuard">隠れている映像は資料に戻ると再開します。</span></li>
            <li v-if="practice">{{ pip ? '小窓' : '登壇者画面' }}で資料の切り替えとコメントを確認します。</li>
            <li v-else>{{ online ? '参加者に、資料の切り替えとコメントが見えるか聞いてください。' : '客席から資料の切り替えとコメントが見えるか確認します。' }}</li>
          </ol>
        </template>
      </div>
      <template v-else-if="!stream && !captureWarning">
        <p>「画面収録開始」から共有する画面を選んでください。（このウィンドウは動かせます）</p>
        <p v-if="capture.settings.value.autoMinimize">収録が始まると操作パネルは自動で最小化されます。</p>
      </template>
      <p v-if="pipError" role="alert">{{ pipError }}</p>
      <p v-if="!guided && pip" class="pip-hint">配信先では「だんまくんタブ本体」を共有してください。<template
          v-if="needsMirrorGuard">小窓が繰り返し映る場合は、別のモニターに移動してください。(firefoxの場合は縮小化できます)</template></p>
      <p v-else-if="!guided && stream && canOpenPip && !openingPip" class="pip-hint">「小窓で表示」を押すと、コメント付きの映像が開きます。</p>
      <PracticePanel v-if="practice" :capture="capture" :pip-video="diagnosticVideoRefs.pipVideo"
        :experimental-pip-available="!!pipApi" @comment="practiceComment" @experimental="openExperimentalPip" />
      <div class="actions">
        <XpButton icon="guide" v-if="!guided" @click="step = 'method'">登壇準備ガイド</XpButton>
        <XpButton icon="skip" v-if="guided && (!stream || step === 'method')" :disabled="selecting"
          @click="finishGuide">
          案内をスキップ</XpButton>
        <XpButton icon="back" v-if="step === 'source' || step === 'preview'" :disabled="selecting"
          @click="step = 'method'">戻る
        </XpButton>
        <XpButton icon="back" v-if="step === 'output'" @click="step = canOpenPip ? 'preview' : 'method'">戻る</XpButton>
        <XpButton icon="next" primary v-if="step === 'method'"
          @click="step = stream ? (canOpenPip ? 'preview' : 'output') : 'source'">次へ</XpButton>
        <CaptureSettingsDialog :show-button="step === 'source' || !guided" :capture="dialogCapture" presenter />
        <XpButton icon="pip" v-if="stream && canOpenPip && step !== 'method' && !(step === 'output' && pip)"
          :disabled="openingPip" @click="pip ? closePip() : openPip()">{{ pip ?
            '小窓を閉じる'
            :
            '小窓で表示' }}</XpButton>
        <XpButton :icon="fullscreen ? 'shrink' : 'expand'" v-if="!guided || step === 'output'"
          @click="toggleFullscreen">
          {{ fullscreen ? '全画面を終了' : '全画面' }}
        </XpButton>
        <XpButton icon="stop" v-if="stream && !guided" :disabled="selecting" @click="stopCapture">画面収録停止</XpButton>
        <XpButton icon="screen" :primary="!stream" v-if="step !== 'method'" :disabled="selecting" @click="startCapture">
          {{ selecting ? '選択中…' : step === 'output' ? '資料を選び直す' : stream || captureWarning ? '再共有' : guided ? '発表資料を選択'
            :
            '画面収録開始' }}
        </XpButton>
        <XpButton icon="next" primary v-if="step === 'preview'" :disabled="selecting" @click="step = 'output'">次へ
        </XpButton>
        <XpButton icon="done" primary v-if="step === 'output'" :disabled="selecting" @click="finishGuide">準備完了
        </XpButton>
      </div>
      <template #status>
        <XpStatusBar v-if="practice">練習中・サーバー未接続</XpStatusBar>
        <XpStatusBar v-else>コメント配信：{{ connectionStatus }}</XpStatusBar>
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
      <p>{{ practice ? '練習を終了しますか？' : '発表場から退出しますか？' }}</p>
      <p v-if="stream">資料の取り込みも終了します。</p>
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

.marked {
  --banner-height: clamp(38px, 10dvh, 96px);

  .controls {
    max-height: calc(100dvh - var(--banner-height) - 2 * var(--xp-space));

    &:not(.moved) {
      margin-top: calc(var(--banner-height) + var(--xp-space));
    }
  }
}

.share-banner {
  position: absolute;
  inset: 0 0 auto;
  height: var(--banner-height);
  display: grid;
  place-items: center;
  background: #09682c;
  color: white;
  font: bold min(5.6vw, 5.5dvh) / 1.2 var(--xp-font);
  z-index: 2;
}

.return-notice {
  position: absolute;
  z-index: 3;
  padding: 1rem;
  max-width: 85%;
  max-height: 75%;
  overflow: auto;
  text-align: center;
  background: #102541ed;
  color: white;
  border-radius: 6px;

  strong {
    font-size: clamp(18px, 3vw, 32px);
  }

  p:first-of-type {
    color: #ffe893;
    font-size: 1.2rem;
  }
}

.wiki-help {
  display: grid;
  place-items: center;
  flex: none;
  width: 19px;
  height: 19px;
  margin-right: 2px;
  border: 1px solid white;
  border-radius: 3px;
  background: var(--xp-taskbar);
  color: white;
  font: bold 16px Arial, sans-serif;
  text-decoration: none;

  &:hover,
  &:focus-visible {
    outline: 2px solid #ffc35c;
  }
}

.step-track,
.step-progress {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.35rem;
  font-size: 12px;

  [aria-current] {
    color: var(--xp-accent);
    font-weight: bold;
  }

  progress {
    flex: 1;
    min-width: 0;
    height: 14px;
    accent-color: var(--xp-success);
  }
}

.pip {
  background: black;
}

// 共有候補に本体と同じタイトルが出ても、縮小画像から判別できるようにする。
.pip-label {
  position: fixed;
  z-index: 3;
  bottom: 0;
  right: 0;
  background: #ae1616;
  color: white;
  padding: 0.2em 0.5em;
  font: bold min(12px, 6vw, 12vh) / 1.3 var(--xp-font);
  white-space: nowrap;
  text-align: center;
  pointer-events: none;

  &.preparing {
    left: 0;
    font-size: min(6vw, 13vh);
  }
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

.sharing-notice {
  position: absolute;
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
  bottom: 24%;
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

.guide {
  line-height: 1.55;
  margin-bottom: 1rem;

  h2 {
    font-size: 1rem;
    color: var(--xp-accent);
  }

  label {
    margin-block: 0.4rem;
    cursor: pointer;
  }

  ul,
  ol {
    padding-left: 1.4rem;
  }

  li+li {
    margin-top: 0.25rem;
  }

  .practice-note,
  .macos-share-note {
    background: #fffbdc;
    padding: 0.35rem 0.6rem;
    border: 1px solid #dbc889;
  }

  .avoid {
    color: var(--xp-error);
  }
}

.output-target {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.65rem;
  background: #f4f9ff;
  border: 1px solid #6999db;
  border-radius: 4px;
  padding: 0.55rem;

  strong {
    color: #003e98;
  }

  .sample {
    flex: none;
    width: 5.5rem;
    height: 3.2rem;
    display: grid;
    place-items: center;
    background: linear-gradient(#1461cc 14%, white 14%);
    border: 2px solid #1461cc;
    border-radius: 4px;
    font-size: 12px;

    span {
      align-self: end;
      color: #16447a;
    }

    b {
      color: white;
      text-shadow: 1px 1px 2px black, -1px -1px 2px black;
    }
  }
}

.controls {
  max-height: calc(100dvh - 2 * var(--xp-space));
  overflow: auto;
  z-index: 2;
  width: min(27rem, 100% - 2 * var(--xp-space));

  &.sharing {
    --xp-space: 0.5rem;
    place-self: start end;
    margin: var(--xp-space);
    width: max-content;
    max-width: calc(100% - 2 * var(--xp-space));
  }

  &.sharing:not(.minimized) {
    width: min(27rem, 100% - 2 * var(--xp-space));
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

  @media (max-width: 460px) {
    display: none;
  }
}

.actions {
  border-top: 1px solid #bbb8a8;
  padding-top: 0.75rem;
  margin-top: 0.75rem;
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.5rem;
}
</style>
