import { computed, ref, watch, type Ref } from 'vue'
import { useEventListener } from '@vueuse/core'
import { cursorMode, qualities, surfaces } from './useCaptureSettings'
import type { useScreenCapture } from './useScreenCapture'
import type { useRenderKeepAlive } from './useRenderKeepAlive'

function formatDuration(totalSeconds: number) {
  const parts = [
    Math.floor(totalSeconds / 3600),
    Math.floor(totalSeconds / 60) % 60,
    totalSeconds % 60,
  ]
  return parts.map(n => String(n).padStart(2, '0')).join(':')
}

function formatResolutionAndFps(settings: MediaTrackSettings, activeState: string) {
  if (activeState === '未開始') return '未開始'
  const { width, height, frameRate } = settings
  const resolution = width && height ? `${width} × ${height}` : '不明'
  const fps = frameRate !== undefined ? `${frameRate}fps` : '不明'
  return `${resolution} / ${fps}`
}

function readVisibility() {
  if (typeof document === 'undefined') return '不明'
  return document.hidden ? `非表示 (${document.visibilityState})` : `表示中 (${document.visibilityState})`
}

function environment() {
  const ua = navigator.userAgent
  const os = ua.match(/(?:Windows NT|Android|Mac OS X|iPhone OS) [\d._]+|Linux|CrOS [\w_]+ [\d.]+/)?.[0]
  const browser = ua.match(/(?:Edg|OPR|Firefox|CriOS|FxiOS)\/[\d.]+/)?.[0]
    ?? ua.match(/Chrome\/[\d.]+/)?.[0] ?? ua.match(/Version\/([\d.]+).*Safari/)?.[1]?.replace(/^/, 'Safari/')
  return { OS: os ?? '不明', ブラウザ: browser ?? '不明' }
}

export function useCaptureDiagnostics(
  { stream, video, applied, lockStatus, endedCount }: ReturnType<typeof useScreenCapture>,
  pipVideo: Ref<HTMLVideoElement | undefined>,
  keepAlive?: ReturnType<typeof useRenderKeepAlive>,
) {
  const platform = environment()
  const seconds = ref(0)
  const mutes = ref(0)
  const state = ref('未開始')
  const source = ref<MediaTrackSettings>({})
  const mainFrames = ref('未表示')
  const pipFrames = ref('未表示')
  const parentVisibility = ref(readVisibility())
  useEventListener(typeof document !== 'undefined' ? document : undefined, 'visibilitychange', () => {
    parentVisibility.value = readVisibility()
  })
  let started = 0
  let elapsed = 0
  let previous: MediaStreamTrack | undefined

  watch(stream, (capture, _, cleanup) => {
    const now = performance.now()
    if (previous) {
      elapsed += now - started
      seconds.value = Math.floor(elapsed / 1000)
      state.value = 'ended'
    }
    previous = capture?.getVideoTracks()[0]
    const track = previous
    if (!track) return
    started = now
    function update() {
      source.value = track!.getSettings()
      state.value = track!.readyState + (track!.muted ? '（ミュート）' : '（非ミュート）')
      seconds.value = Math.floor((elapsed + performance.now() - started) / 1000)
    }
    const events = new AbortController()
    const options = { signal: events.signal }
    track.addEventListener('mute', () => { mutes.value++; update() }, options)
    track.addEventListener('unmute', update, options)
    update()
    const timer = window.setInterval(update, 1000)
    cleanup(() => {
      events.abort()
      window.clearInterval(timer)
    })
  }, { flush: 'sync' })

  function watchFrames(elementRef: Ref<HTMLVideoElement | undefined>, status: Ref<string>) {
    watch(elementRef, (element, _, cleanup) => {
      status.value = element ? 'フレーム待機中' : '未表示'
      if (!element) return
      if (typeof element.requestVideoFrameCallback !== 'function') {
        if (typeof element.getVideoPlaybackQuality !== 'function') {
          status.value = '映像更新監視API非対応'
          return
        }
        let frameCount = element.getVideoPlaybackQuality().totalVideoFrames
        let lastFrameAt = performance.now()
        const timer = window.setInterval(() => {
          const currentCount = element.getVideoPlaybackQuality().totalVideoFrames
          if (currentCount > frameCount) {
            frameCount = currentCount
            lastFrameAt = performance.now()
          }
          status.value = frameCount
            ? `${frameCount} フレーム / ${Math.floor((performance.now() - lastFrameAt) / 1000)} 秒前`
            : 'まだフレームなし'
        }, 1000)
        cleanup(() => window.clearInterval(timer))
        return
      }

      let callbackId = 0
      let count = 0
      let lastFrameAt = 0
      function updateStatus() {
        status.value = count
          ? `${count} フレーム / ${Math.floor((performance.now() - lastFrameAt) / 1000)} 秒前`
          : 'まだフレームなし'
      }
      function onFrame(now: number) {
        count++
        lastFrameAt = now
        updateStatus()
        callbackId = element!.requestVideoFrameCallback(onFrame)
      }

      callbackId = element.requestVideoFrameCallback(onFrame)
      const timer = window.setInterval(updateStatus, 1000)
      cleanup(() => {
        window.clearInterval(timer)
        element.cancelVideoFrameCallback(callbackId)
      })
    }, { immediate: true, flush: 'sync' })
  }
  watchFrames(video, mainFrames)
  watchFrames(pipVideo, pipFrames)

  const rows = computed(() => {
    const { displaySurface, width, height, frameRate } = source.value
    const fps = qualities[applied.value.quality].fps
    const keepAliveRows = keepAlive
      ? {
          描画維持モード: keepAlive.statusLabel.value,
          '自己キャプチャ開始/終了': `${keepAlive.startCount.value}回 / ${keepAlive.stopCount.value}回`,
          自己キャプチャ継続時間: formatDuration(keepAlive.durationSeconds.value),
          '自己キャプチャTrack状態': keepAlive.trackState.value,
          '自己キャプチャ解像度/FPS': formatResolutionAndFps(keepAlive.trackSettings.value, keepAlive.trackState.value),
          自己キャプチャ対象: keepAlive.targetKind.value,
          自己キャプチャエラー: keepAlive.errorType.value,
        }
      : {}
    return {
      ...platform,
      親ウィンドウ可視性: parentVisibility.value,
      共有対象: displaySurface && Object.hasOwn(surfaces, displaySurface) ? surfaces[displaySurface as keyof typeof surfaces] : '不明',
      カーソル収録: cursorMode(source.value),
      解像度: width && height ? width + ' × ' + height : '不明',
      'FPS上限': state.value === '未開始' ? '未開始' : fps || '指定なし',
      'トラック設定FPS': frameRate ?? '不明',
      元タブ映像更新: mainFrames.value,
      小窓映像更新: pipFrames.value,
      'Wake Lock': lockStatus.value,
      経過時間: formatDuration(seconds.value),
      映像トラック: state.value,
      ミュート発生回数: mutes.value,
      意図しない終了回数: endedCount.value,
      ...keepAliveRows,
    }
  })
  const markdown = computed(() => Object.entries(rows.value).map(([key, value]) => '- ' + key + '：' + value).join('\n'))
  return { rows, markdown }
}
