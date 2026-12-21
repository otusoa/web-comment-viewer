import { useStorage } from '@vueuse/core'
import { computed } from 'vue'

export const surfaces = { browser: 'ブラウザタブ', window: 'ウィンドウ', monitor: '画面全体' }
export const qualities = {
  light: { label: '軽量（720p・10fps）', width: 1280, height: 720, fps: 10 },
  standard: { label: '標準（1080p・15fps）', width: 1920, height: 1080, fps: 15 },
  high: { label: '高画質（1080p・30fps）', width: 1920, height: 1080, fps: 30 },
  auto: { label: '自動', width: 0, height: 0, fps: 0 },
}

export interface CaptureSettings {
  surface: keyof typeof surfaces
  quality: keyof typeof qualities
  hideCursor: boolean
  hideWarning: boolean
  autoMinimize: boolean
  autoPip: boolean
  autoFullscreen: boolean
  focusSource: boolean
}

export function useCaptureSettings() {
  const saved = useStorage<CaptureSettings>('cp-lt.capture', {
    surface: 'browser', quality: 'standard', hideWarning: false, hideCursor: false,
    autoMinimize: true, autoPip: true, autoFullscreen: true, focusSource: true,
  })
  return computed<CaptureSettings>({
    get() {
      const value = saved.value
      return {
        surface: typeof value?.surface === 'string' && Object.hasOwn(surfaces, value.surface) ? value.surface : 'browser',
        quality: typeof value?.quality === 'string' && Object.hasOwn(qualities, value.quality) ? value.quality : 'standard',
        hideWarning: value?.hideWarning === true,
        hideCursor: value?.hideCursor === true,
        autoMinimize: value?.autoMinimize !== false,
        autoPip: value?.autoPip !== false,
        autoFullscreen: value?.autoFullscreen !== false,
        focusSource: value?.focusSource !== false,
      }
    },
    set(value) { saved.value = { ...value } },
  })
}

export function cursorMode(settings?: MediaTrackSettings) {
  const cursor = settings && 'cursor' in settings ? settings.cursor : undefined
  switch (cursor) {
    case 'never': return '収録しない（never）'
    case 'always': return '常に収録（always）'
    case 'motion': return '移動時のみ収録（motion）'
    default: return '取得できません'
  }
}

export function captureOptions({ surface, quality, hideCursor }: CaptureSettings) {
  const preset = qualities[quality]
  return {
    video: {
      displaySurface: surface,
      ...(hideCursor ? { cursor: 'never' as const } : {}),
      ...(preset.fps ? {
        width: { ideal: preset.width },
        height: { ideal: preset.height },
        frameRate: { max: preset.fps },
      } : {}),
    },
    audio: false,
    selfBrowserSurface: 'exclude',
    surfaceSwitching: 'include',
  } as const
}
