import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

type RelatedApp = { platform: string }
type NavigatorWithPwa = Navigator & {
  standalone?: boolean
  getInstalledRelatedApps?: () => Promise<RelatedApp[]>
}

const standaloneModes = [
  '(display-mode: standalone)',
  '(display-mode: minimal-ui)',
  '(display-mode: fullscreen)',
  '(display-mode: window-controls-overlay)',
].join(', ')

function detectPwaMode() {
  const displayMode = typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia(standaloneModes).matches
  const iosStandalone = typeof navigator !== 'undefined'
    && (navigator as NavigatorWithPwa).standalone === true
  return displayMode || iosStandalone
}

export function usePwaMode() {
  const isPwa = ref(detectPwaMode())
  const hasInstalledPwa = ref(isPwa.value)
  const installationCompleted = ref(false)
  const installCheckError = ref('')
  let displayMode: MediaQueryList | undefined

  function update() {
    isPwa.value = detectPwaMode()
    if (isPwa.value) hasInstalledPwa.value = true
  }

  async function checkInstalledPwa() {
    const getInstalledRelatedApps = (navigator as NavigatorWithPwa).getInstalledRelatedApps
    if (typeof getInstalledRelatedApps !== 'function') return
    try {
      const apps = await getInstalledRelatedApps.call(navigator)
      hasInstalledPwa.value = hasInstalledPwa.value || isPwa.value || apps.some(app => app.platform === 'webapp')
    } catch {
      installCheckError.value = 'インストール済みアプリを確認できませんでした。'
    }
  }

  function markInstalled() {
    hasInstalledPwa.value = true
    installationCompleted.value = true
  }

  onMounted(() => {
    if (typeof window.matchMedia === 'function') {
      displayMode = window.matchMedia(standaloneModes)
      displayMode.addEventListener('change', update)
    }
    window.addEventListener('appinstalled', markInstalled)
    void checkInstalledPwa()
  })
  onBeforeUnmount(() => {
    displayMode?.removeEventListener('change', update)
    window.removeEventListener('appinstalled', markInstalled)
  })

  return {
    isPwa: computed(() => isPwa.value),
    hasInstalledPwa: computed(() => hasInstalledPwa.value),
    installationCompleted: computed(() => installationCompleted.value),
    installCheckError: computed(() => installCheckError.value),
  }
}
