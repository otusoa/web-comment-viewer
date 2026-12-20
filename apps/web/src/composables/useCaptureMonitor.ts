import { ref, watch, type Ref } from 'vue'

const stallMs = 10_000
const muteMs = 3_000

export function useCaptureMonitor(stream: Ref<MediaStream | undefined>, video: Ref<HTMLVideoElement | undefined>, onEnded: () => void) {
  const warning = ref('')

  watch(stream, (capture, _, cleanup) => {
    warning.value = ''
    const element = video.value
    if (!capture || !element) return
    const track = capture.getVideoTracks()[0]
    const events = new AbortController()
    const options = { signal: events.signal }
    let lastFrame = performance.now()
    let mutedAt = track.muted ? lastFrame : undefined
    let frameId: number | undefined
    let previousTime = element.currentTime

    function report(message: string) {
      if (warning.value === message) return
      warning.value = message
      if (message) console.warn('[画面共有]', message, { state: track.readyState, muted: track.muted })
    }

    function ended() {
      stream.value = undefined
      element!.srcObject = null
      report('画面共有が終了しました。')
    }

    function frame() {
      lastFrame = performance.now()
      frameId = element!.requestVideoFrameCallback(frame)
    }

    if (typeof element.requestVideoFrameCallback === 'function') frame()
    track.addEventListener('ended', () => {
      onEnded()
      ended()
    }, options)
    capture.addEventListener('inactive', ended, options)
    track.addEventListener('mute', () => { mutedAt = performance.now() }, options)
    track.addEventListener('unmute', () => {
      mutedAt = undefined
      lastFrame = performance.now()
      report('')
    }, options)
    document.addEventListener('visibilitychange', () => {
      lastFrame = performance.now()
    }, options)

    const timer = window.setInterval(() => {
      if (!capture.active || track.readyState === 'ended') return ended()
      if (document.hidden) return
      const now = performance.now()
      if (frameId === undefined && previousTime !== element.currentTime) {
        previousTime = element.currentTime
        lastFrame = now
      }
      if (element.error) report('映像を再生できません。')
      else if (mutedAt !== undefined && now - mutedAt >= muteMs) report('共有元から映像が届いていません。')
      else if (now - lastFrame >= stallMs) report('映像が10秒以上更新されていません。')
      else report('')
    }, 1000)

    cleanup(() => {
      events.abort()
      window.clearInterval(timer)
      if (frameId !== undefined) element.cancelVideoFrameCallback(frameId)
      for (const item of capture.getTracks()) item.stop()
    })
  }, { flush: 'sync' })

  return warning
}
