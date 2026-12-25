import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { useEventListener } from '@vueuse/core'
import { surfaces } from './useCaptureSettings'

export type KeepAliveStatus = 'idle' | 'selecting' | 'active' | 'stopped' | 'error'

const statusLabels: Record<KeepAliveStatus, string> = {
  idle: '無効',
  selecting: '画面選択中',
  active: '有効',
  stopped: '終了',
  error: 'エラー',
}

interface CaptureHandleInfo {
  origin?: string
  handle?: string
}

type MediaDevicesWithCaptureHandle = MediaDevices & {
  setCaptureHandleConfig?: (config: {
    handle?: string
    exposeOrigin?: boolean
    permittedOrigins?: string[]
  }) => void
}

type TrackWithCaptureHandle = MediaStreamTrack & {
  getCaptureHandle?: () => CaptureHandleInfo | null
}

type KeepAliveDisplayMediaOptions = DisplayMediaStreamOptions & {
  preferCurrentTab?: boolean
  selfBrowserSurface?: 'include' | 'exclude'
  surfaceSwitching?: 'include' | 'exclude'
}

function createCaptureHandleId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `cp-lt-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function resolveTargetKind(displaySurface: string | undefined, verifiedSelfTab: boolean) {
  if (verifiedSelfTab) return 'ブラウザタブ（現在のだんまくんと確認）'
  if (displaySurface && Object.hasOwn(surfaces, displaySurface)) {
    return surfaces[displaySurface as keyof typeof surfaces]
  }
  return '不明'
}

export function useRenderKeepAlive() {
  const stream = shallowRef<MediaStream>()
  const status = ref<KeepAliveStatus>('idle')
  const statusLabel = computed(() => statusLabels[status.value])
  const error = ref('')
  const errorType = ref('なし')
  const startCount = ref(0)
  const stopCount = ref(0)
  const durationSeconds = ref(0)
  const trackState = ref('未開始')
  const trackSettings = ref<MediaTrackSettings>({})
  const targetKind = ref('未開始')

  let pending: AbortController | undefined
  let activeCleanup: (() => void) | undefined
  let startedAt = 0
  let accumulatedMs = 0
  const expectedHandle = createCaptureHandleId()
  let captureHandleConfigured = false

  function configureCaptureHandle() {
    const mediaDevices = navigator.mediaDevices as MediaDevicesWithCaptureHandle | undefined
    if (!mediaDevices || typeof mediaDevices.setCaptureHandleConfig !== 'function') {
      captureHandleConfigured = false
      return
    }
    try {
      mediaDevices.setCaptureHandleConfig({
        handle: expectedHandle,
        exposeOrigin: true,
        permittedOrigins: [window.location.origin],
      })
      captureHandleConfigured = true
    } catch {
      captureHandleConfigured = false
    }
  }

  function stopTracks(target?: MediaStream) {
    if (!target) return
    for (const track of target.getTracks()) {
      track.stop()
    }
  }

  function finalizeActive(nextStatus: 'stopped' | 'error' = 'stopped') {
    if (activeCleanup) {
      activeCleanup()
      activeCleanup = undefined
    }
    const current = stream.value
    if (current) {
      accumulatedMs += Math.max(0, performance.now() - startedAt)
      durationSeconds.value = Math.floor(accumulatedMs / 1000)
      stream.value = undefined
      stopTracks(current)
      trackState.value = 'ended'
      stopCount.value++
    }
    status.value = nextStatus
  }

  function stop() {
    if (pending) {
      pending.abort()
      pending = undefined
      if (!stream.value && status.value === 'selecting') {
        status.value = startCount.value > 0 ? 'stopped' : 'idle'
      }
    }
    if (stream.value) {
      finalizeActive('stopped')
    }
  }

  async function start() {
    if (status.value === 'selecting' || status.value === 'active') return

    error.value = ''
    errorType.value = 'なし'

    if (!navigator.mediaDevices?.getDisplayMedia) {
      status.value = 'error'
      errorType.value = 'API非対応'
      error.value = 'このブラウザは画面共有 API に対応していません。'
      return
    }

    if (stream.value) {
      finalizeActive('stopped')
    }

    configureCaptureHandle()

    const request = new AbortController()
    pending = request
    status.value = 'selecting'

    let candidate: MediaStream | undefined
    try {
      const options: KeepAliveDisplayMediaOptions = {
        video: true,
        audio: false,
        preferCurrentTab: true,
        selfBrowserSurface: 'include',
        surfaceSwitching: 'exclude',
      }
      candidate = await navigator.mediaDevices.getDisplayMedia(options)

      if (request.signal.aborted) {
        stopTracks(candidate)
        candidate = undefined
        return
      }

      const track = candidate.getVideoTracks()[0] as TrackWithCaptureHandle | undefined
      if (!track || !candidate.active || track.readyState === 'ended') {
        stopTracks(candidate)
        candidate = undefined
        status.value = 'error'
        errorType.value = 'トラック取得失敗'
        error.value = '有効な映像トラックを取得できませんでした。もう一度お試しください。'
        return
      }

      const settings = track.getSettings()
      if (settings.displaySurface && settings.displaySurface !== 'browser') {
        stopTracks(candidate)
        candidate = undefined
        targetKind.value = resolveTargetKind(settings.displaySurface, false)
        status.value = 'error'
        errorType.value = '対象不一致（タブ以外）'
        error.value = 'ブラウザタブ以外が選択されました。現在のだんまくんのタブを選択し直してください。'
        return
      }

      let verifiedSelfTab = false
      if (captureHandleConfigured && typeof track.getCaptureHandle === 'function') {
        const handleInfo = track.getCaptureHandle()
        if (!handleInfo || handleInfo.handle !== expectedHandle) {
          stopTracks(candidate)
          candidate = undefined
          targetKind.value = resolveTargetKind(settings.displaySurface, false)
          status.value = 'error'
          errorType.value = '対象不一致（別タブ）'
          error.value = '現在のだんまくん以外のタブが選択された可能性があります。このタブ自身を選択し直してください。'
          return
        }
        verifiedSelfTab = true
      }

      const events = new AbortController()
      const signalOption = { signal: events.signal }
      const currentStream = candidate
      candidate = undefined

      startedAt = performance.now()
      stream.value = currentStream
      startCount.value++
      targetKind.value = resolveTargetKind(settings.displaySurface, verifiedSelfTab)
      status.value = 'active'

      const updateTrackMetrics = () => {
        if (stream.value !== currentStream) return
        trackSettings.value = track.getSettings()
        trackState.value = track.readyState + (track.muted ? '（ミュート）' : '（非ミュート）')
        durationSeconds.value = Math.floor((accumulatedMs + Math.max(0, performance.now() - startedAt)) / 1000)
      }

      const handleExternalStop = () => {
        if (stream.value !== currentStream) return
        finalizeActive('stopped')
      }

      track.addEventListener('ended', handleExternalStop, signalOption)
      currentStream.addEventListener('inactive', handleExternalStop, signalOption)
      track.addEventListener('mute', updateTrackMetrics, signalOption)
      track.addEventListener('unmute', updateTrackMetrics, signalOption)
      updateTrackMetrics()

      const timer = window.setInterval(updateTrackMetrics, 1000)
      activeCleanup = () => {
        events.abort()
        window.clearInterval(timer)
      }
    } catch (cause) {
      stopTracks(candidate)
      candidate = undefined
      if (!request.signal.aborted) {
        status.value = 'error'
        const isNotAllowed = cause instanceof DOMException && cause.name === 'NotAllowedError'
        errorType.value = isNotAllowed ? '選択キャンセル' : '取得失敗'
        error.value = isNotAllowed
          ? '画面選択がキャンセルされたか、許可されませんでした。'
          : '自己キャプチャを開始できませんでした。もう一度お試しください。'
      }
    } finally {
      if (pending === request) {
        pending = undefined
      }
    }
  }

  useEventListener(window, 'pagehide', stop)
  onBeforeUnmount(stop)

  return {
    stream,
    status,
    statusLabel,
    error,
    errorType,
    startCount,
    stopCount,
    durationSeconds,
    trackState,
    trackSettings,
    targetKind,
    start,
    stop,
  }
}
