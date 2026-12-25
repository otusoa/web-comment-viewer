import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useEventListener, useWakeLock } from '@vueuse/core'
import { captureOptions, useCaptureSettings, type CaptureSettings } from './useCaptureSettings'
import { useCaptureMonitor } from './useCaptureMonitor'

function displayOptions(settings: CaptureSettings, sourceWindow: Window) {
  const options = captureOptions(settings)
  // フォーカスの指定は共有開始時だけ有効。再共有ごとに新しく作る。
  const { CaptureController } = sourceWindow as Window & {
    CaptureController?: new () => { setFocusBehavior(behavior: 'focus-capturing-application' | 'focus-captured-surface'): void }
  }
  if (!CaptureController) return options
  try {
    const controller = new CaptureController()
    controller.setFocusBehavior(settings.focusSource ? 'focus-captured-surface' : 'focus-capturing-application')
    return { ...options, controller }
  } catch {
    return options
  }
}

export function useScreenCapture(
  onSelected?: (settings: CaptureSettings, surface: string | undefined, sourceWindow: Window) => void,
) {
  const video = ref<HTMLVideoElement>()
  const stream = shallowRef<MediaStream>()
  const settings = useCaptureSettings()
  const applied = shallowRef(settings.value)
  const selecting = ref(false)
  const error = ref('')
  const showWarning = ref(false)
  const endedCount = ref(0)
  const captureWarning = useCaptureMonitor(stream, video, () => { endedCount.value++ })
  const lock = useWakeLock()
  const lockStatus = computed(() => {
    if (!lock.isSupported.value) return '非対応'
    return stream.value && lock.isActive.value && !lock.sentinel.value?.released ? '有効' : '未取得'
  })
  let pending: AbortController | undefined
  let pendingWindow: Window | undefined
  let requesting = false

  async function syncLock() {
    if (requesting) return
    requesting = true
    try {
      if (!stream.value || document.hidden) await lock.release()
      else if (lock.isSupported.value && lockStatus.value !== '有効') await lock.request('screen')
    } catch {
      // 自動消灯防止を利用できない場合も収録は続ける。
    } finally {
      requesting = false
      if ((!stream.value || document.hidden) && lock.sentinel.value) void lock.release().catch(() => {})
    }
  }
  watch(stream, syncLock, { flush: 'sync' })
  useEventListener(document, 'visibilitychange', syncLock)

  function stopCapture() {
    pending?.abort()
    pending = undefined
    pendingWindow = undefined
    selecting.value = false
    showWarning.value = false
    captureWarning.value = ''
    stream.value = undefined
    if (video.value) video.value.srcObject = null
  }
  useEventListener(window, 'pagehide', stopCapture)
  onBeforeUnmount(stopCapture)

  function cancelPendingCapture(sourceWindow: Window) {
    if (pendingWindow !== sourceWindow) return
    pending?.abort()
    pending = undefined
    pendingWindow = undefined
    selecting.value = false
  }

  async function startCapture(sourceWindow: Window = window) {
    if (selecting.value) return
    showWarning.value = false
    error.value = ''
    if (!sourceWindow.navigator.mediaDevices?.getDisplayMedia) {
      error.value = sourceWindow === window
        ? '画面共有に対応したブラウザで、HTTPS または localhost から開いてください。'
        : 'この小窓から画面収録を開始できません。元の画面から従来方式を利用してください。'
      return
    }
    const request = new AbortController()
    const choice = { ...settings.value }
    pending = request
    pendingWindow = sourceWindow
    selecting.value = true
    let candidate: MediaStream | undefined
    const probe = document.createElement('video')
    try {
      candidate = await sourceWindow.navigator.mediaDevices.getDisplayMedia(
        onSelected ? displayOptions(choice, sourceWindow) : captureOptions(choice),
      )
      if (request.signal.aborted) return
      const track = candidate.getVideoTracks()[0]
      if (!track || !candidate.active) throw new Error()
      onSelected?.(choice, track.getSettings().displaySurface, sourceWindow)
      // 新しい映像が再生できるまで、現在の共有と監視を維持する。
      probe.muted = true
      probe.playsInline = true
      probe.srcObject = candidate
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(12000)])
      await Promise.race([
        probe.play(),
        new Promise<never>((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        }),
      ])
      if (request.signal.aborted || !video.value || track.readyState !== 'live') throw new Error()
      const surface = track.getSettings().displaySurface
      video.value.srcObject = candidate
      applied.value = choice
      stream.value = candidate
      candidate = undefined
      const current = stream.value
      void video.value.play().catch(() => {
        if (stream.value === current) captureWarning.value = '映像を再生できません。'
      })
      const desktop = (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints < 2)
        || (/Linux/.test(navigator.userAgent) && !/Android|CrOS/.test(navigator.userAgent))
      showWarning.value = !settings.value.hideWarning && desktop
        && (surface === 'window' || surface === 'monitor')
    } catch (cause) {
      if (!request.signal.aborted) {
        error.value = cause instanceof DOMException && cause.name === 'NotAllowedError'
          ? '画面共有がキャンセルされたか、許可されませんでした。'
          : '画面収録を開始できませんでした。共有先を選び直してください。'
      }
    } finally {
      probe.srcObject = null
      for (const track of candidate?.getTracks() ?? []) track.stop()
      if (pending === request) {
        pending = undefined
        pendingWindow = undefined
        selecting.value = false
      }
    }
  }

  return {
    video, stream, settings, applied, selecting, error, showWarning, captureWarning, lockStatus, endedCount,
    startCapture, cancelPendingCapture, stopCapture,
  }
}
