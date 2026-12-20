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
  hideWarning: boolean
}

export function useCaptureSettings() {
  const saved = useStorage<CaptureSettings>('cp-lt.capture', {
    surface: 'browser', quality: 'standard', hideWarning: false,
  })
  return computed<CaptureSettings>({
    get() {
      const value = saved.value
      return {
        surface: typeof value?.surface === 'string' && Object.hasOwn(surfaces, value.surface) ? value.surface : 'browser',
        quality: typeof value?.quality === 'string' && Object.hasOwn(qualities, value.quality) ? value.quality : 'standard',
        hideWarning: value?.hideWarning === true,
      }
    },
    set(value) { saved.value = { ...value } },
  })
}

export function captureOptions({ surface, quality }: CaptureSettings) {
  const preset = qualities[quality]
  return {
    video: {
      displaySurface: surface,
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
