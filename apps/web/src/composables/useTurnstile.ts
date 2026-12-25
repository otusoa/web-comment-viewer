import { useScriptTag } from '@vueuse/core'
import { onBeforeUnmount, onMounted, ref } from 'vue'

const scriptUrl = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
const script = useScriptTag(scriptUrl, undefined, { manual: true })

export function useTurnstile(action: 'admin_login' | 'cohost_login' | 'room_entry' | 'capture_test' | 'operator_register' | 'operator_reset', update: (token: string | null) => void) {
  const element = ref<HTMLElement>()
  const message = ref('')
  const failed = ref(false)
  const checking = ref(false)
  let widget: string | undefined
  let timer: number | undefined
  let progressTimer: number | undefined
  let generation = 0
  let retries = 0
  let siteKey: string | undefined
  const controller = new AbortController()

  function setChecking(value: boolean, delay = 0) {
    window.clearTimeout(progressTimer)
    progressTimer = undefined
    checking.value = false
    if (value) {
      progressTimer = window.setTimeout(() => {
        checking.value = true
        progressTimer = undefined
      }, delay)
    }
  }

  function clear() {
    generation++
    window.clearTimeout(timer)
    setChecking(false)
    if (widget !== undefined) window.turnstile?.remove(widget)
    widget = undefined
    update(null)
  }

  async function start() {
    clear()
    const current = generation
    failed.value = false
    setChecking(true, 400)
    if (!retries) message.value = 'セキュリティチェック中…'
    function fail(retry = true) {
      if (generation !== current) return
      clear()
      if (retry && retries < 3) {
        retries++
        message.value = `再試行しています…（${retries}/3）`
        setChecking(true, 400)
        timer = window.setTimeout(start, retries * 1000)
      } else {
        failed.value = true
        message.value = '検証に失敗しました。再試行してください。'
      }
    }
    try {
      if (!siteKey) {
        const response = await fetch('/api/turnstile', {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        })
        if (!response.ok) throw new Error()
        const config = await response.json()
        if (generation !== current) return
        // 空文字は無効設定、null は検証待ちを表す。
        if (config.enabled === false) {
          setChecking(false)
          message.value = ''
          update('')
          return
        }
        if (!config.siteKey) return fail(false)
        siteKey = String(config.siteKey)
      }
      if (!window.turnstile) {
        timer = window.setTimeout(() => { script.unload(); fail() }, 12000)
        await script.load()
        if (generation !== current) return
        window.clearTimeout(timer)
      }
      if (!element.value || !window.turnstile) throw new Error()
      widget = window.turnstile.render(element.value, {
        sitekey: siteKey, action, appearance: 'interaction-only', execution: 'render',
        retry: 'never', 'refresh-expired': 'auto', language: 'ja',
        callback(token) {
          if (current !== generation) return
          retries = 0
          setChecking(false)
          message.value = 'セキュリティチェックが完了しました。'
          update(token)
        },
        'before-interactive-callback'() {
          if (current === generation) {
            setChecking(false)
            message.value = 'セキュリティチェックを完了してください。'
          }
        },
        'expired-callback'() {
          if (current !== generation) return
          update(null)
          setChecking(true, 400)
          message.value = 'セキュリティチェック中…'
        },
        'timeout-callback': () => fail(),
        'error-callback'(code) {
          fail(!code.startsWith('110'))
          return true
        },
      })
    } catch {
      if (current !== generation) return
      if (!window.turnstile) script.unload()
      fail()
    }
  }
  function retry() {
    retries = 0
    void start()
  }
  onMounted(start)
  onBeforeUnmount(() => {
    controller.abort()
    clear()
  })
  return { element, message, failed, checking, retry }
}
