import { ref, watch, type Ref } from 'vue'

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
    let mutedAt = track.muted ? performance.now() : undefined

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

    track.addEventListener('ended', () => {
      onEnded()
      ended()
    }, options)
    capture.addEventListener('inactive', ended, options)
    track.addEventListener('mute', () => { mutedAt = performance.now() }, options)
    track.addEventListener('unmute', () => {
      mutedAt = undefined
      report('')
    }, options)

    const timer = window.setInterval(() => {
      if (!capture.active || track.readyState === 'ended') return ended()
      if (document.hidden) return
      const now = performance.now()
      if (element.error) report('映像を再生できません。')
      else if (mutedAt !== undefined && now - mutedAt >= muteMs) report('共有元から映像が届いていません。')
      else report('')
    }, 1000)

    cleanup(() => {
      events.abort()
      window.clearInterval(timer)
      for (const item of capture.getTracks()) item.stop()
    })
  }, { flush: 'sync' })

  return warning
}
