import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRenderer, defineComponent, h, type App } from 'vue'
import { useRenderKeepAlive } from './useRenderKeepAlive'

interface HostNode {
  type: string
  children: HostNode[]
  props: Record<string, unknown>
  parent?: HostNode
  text?: string
}

const renderer = createRenderer<HostNode, HostNode>({
  patchProp() {},
  insert(child, parent) {
    parent.children.push(child)
    child.parent = parent
  },
  remove(child) {
    if (!child.parent) return
    const index = child.parent.children.indexOf(child)
    if (index !== -1) child.parent.children.splice(index, 1)
    child.parent = undefined
  },
  createElement(type) {
    return { type, children: [], props: {} }
  },
  createText(text) {
    return { type: '#text', text, children: [], props: {} }
  },
  createComment(text) {
    return { type: '#comment', text, children: [], props: {} }
  },
  setText(node, text) {
    node.text = text
  },
  setElementText(node, text) {
    node.children = []
    node.text = text
  },
  parentNode(node) {
    return node.parent ?? null
  },
  nextSibling(node) {
    if (!node.parent) return null
    const index = node.parent.children.indexOf(node)
    return node.parent.children[index + 1] ?? null
  },
})

function createMockTrack(options: {
  displaySurface?: string
  width?: number
  height?: number
  frameRate?: number
  captureHandle?: { origin?: string; handle?: string } | null
  withCaptureHandleApi?: boolean
} = {}) {
  const listeners = new Map<string, Set<() => void>>()
  const track = {
    readyState: 'live',
    muted: false,
    stop: vi.fn(() => {
      track.readyState = 'ended'
    }),
    getSettings: vi.fn(() => ({
      displaySurface: options.displaySurface ?? 'browser',
      width: options.width ?? 1280,
      height: options.height ?? 720,
      frameRate: options.frameRate ?? 30,
    })),
    addEventListener: vi.fn((type: string, cb: () => void, opts?: { signal?: AbortSignal }) => {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(cb)
      opts?.signal?.addEventListener('abort', () => listeners.get(type)?.delete(cb), { once: true })
    }),
    removeEventListener: vi.fn(),
    dispatch(type: string) {
      for (const cb of listeners.get(type) ?? []) cb()
    },
    ...(options.withCaptureHandleApi !== false
      ? { getCaptureHandle: vi.fn(() => options.captureHandle ?? null) }
      : {}),
  }
  return track
}

function createMockStream(track: ReturnType<typeof createMockTrack>) {
  const listeners = new Map<string, Set<() => void>>()
  return {
    active: true,
    getTracks: vi.fn(() => [track]),
    getVideoTracks: vi.fn(() => [track]),
    addEventListener: vi.fn((type: string, cb: () => void, opts?: { signal?: AbortSignal }) => {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(cb)
      opts?.signal?.addEventListener('abort', () => listeners.get(type)?.delete(cb), { once: true })
    }),
    removeEventListener: vi.fn(),
    dispatch(type: string) {
      for (const cb of listeners.get(type) ?? []) cb()
    },
  }
}

const apps: App[] = []
let windowListeners: Map<string, Set<() => void>>
let configuredHandle: string | undefined

function mountKeepAlive() {
  let state!: ReturnType<typeof useRenderKeepAlive>
  const app = renderer.createApp(defineComponent({
    setup() {
      state = useRenderKeepAlive()
      return () => h('div')
    },
  }))
  app.mount({ type: 'root', children: [], props: {} })
  apps.push(app)
  return { state, app }
}

beforeEach(() => {
  vi.useFakeTimers()
  windowListeners = new Map()
  configuredHandle = undefined
  vi.stubGlobal('window', {
    location: { origin: 'https://example.test' },
    setInterval,
    clearInterval,
    addEventListener: vi.fn((type: string, cb: () => void) => {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set())
      windowListeners.get(type)!.add(cb)
    }),
    removeEventListener: vi.fn((type: string, cb: () => void) => {
      windowListeners.get(type)?.delete(cb)
    }),
  })
  vi.stubGlobal('navigator', {
    mediaDevices: {
      setCaptureHandleConfig: vi.fn((config: { handle?: string }) => {
        configuredHandle = config.handle
      }),
      getDisplayMedia: vi.fn(),
    },
  })
})

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('自己キャプチャを現在のタブとして開始し、停止・終了できる', async () => {
  const { state } = mountKeepAlive()
  expect(state.statusLabel.value).toBe('無効')

  const getDisplayMedia = navigator.mediaDevices.getDisplayMedia as ReturnType<typeof vi.fn>
  getDisplayMedia.mockImplementation(async () => {
    const track = createMockTrack({
      displaySurface: 'browser',
      captureHandle: { origin: 'https://example.test', handle: configuredHandle },
    })
    return createMockStream(track)
  })

  const startPromise = state.start()
  expect(state.statusLabel.value).toBe('画面選択中')
  await startPromise

  expect(getDisplayMedia).toHaveBeenCalledWith({
    video: true,
    audio: false,
    preferCurrentTab: true,
    selfBrowserSurface: 'include',
    surfaceSwitching: 'exclude',
  })
  expect(state.statusLabel.value).toBe('有効')
  expect(state.startCount.value).toBe(1)
  expect(state.stopCount.value).toBe(0)
  expect(state.targetKind.value).toBe('ブラウザタブ（現在のだんまくんと確認）')
  expect(state.trackState.value).toBe('live（非ミュート）')

  vi.advanceTimersByTime(3000)
  expect(state.durationSeconds.value).toBe(3)

  state.stop()
  expect(state.statusLabel.value).toBe('終了')
  expect(state.stopCount.value).toBe(1)
  expect(state.stream.value).toBeUndefined()
  expect(state.trackState.value).toBe('ended')
})

test('タブ以外が選択された場合は即座に停止しエラーになる', async () => {
  const { state } = mountKeepAlive()
  const track = createMockTrack({ displaySurface: 'window' })
  const stream = createMockStream(track)
  const getDisplayMedia = navigator.mediaDevices.getDisplayMedia as ReturnType<typeof vi.fn>
  getDisplayMedia.mockResolvedValue(stream)

  await state.start()

  expect(track.stop).toHaveBeenCalledOnce()
  expect(state.statusLabel.value).toBe('エラー')
  expect(state.errorType.value).toBe('対象不一致（タブ以外）')
  expect(state.stream.value).toBeUndefined()
})

test('Capture Handle が一致しない別タブが選択された場合は即座に停止しエラーになる', async () => {
  const { state } = mountKeepAlive()
  const track = createMockTrack({
    displaySurface: 'browser',
    captureHandle: { origin: 'https://example.test', handle: 'other-tab-handle' },
  })
  const stream = createMockStream(track)
  const getDisplayMedia = navigator.mediaDevices.getDisplayMedia as ReturnType<typeof vi.fn>
  getDisplayMedia.mockResolvedValue(stream)

  await state.start()

  expect(track.stop).toHaveBeenCalledOnce()
  expect(state.statusLabel.value).toBe('エラー')
  expect(state.errorType.value).toBe('対象不一致（別タブ）')
  expect(state.stream.value).toBeUndefined()
})

test('画面選択のキャンセルとAPI非対応を適切に処理する', async () => {
  const { state } = mountKeepAlive()
  const getDisplayMedia = navigator.mediaDevices.getDisplayMedia as ReturnType<typeof vi.fn>
  getDisplayMedia.mockRejectedValue(new DOMException('Permission denied', 'NotAllowedError'))

  await state.start()
  expect(state.statusLabel.value).toBe('エラー')
  expect(state.errorType.value).toBe('選択キャンセル')

  vi.stubGlobal('navigator', {})
  await state.start()
  expect(state.statusLabel.value).toBe('エラー')
  expect(state.errorType.value).toBe('API非対応')
})

test('選択中にアンマウントされた場合、解決したストリームを即座に停止する', async () => {
  const { state, app } = mountKeepAlive()
  let resolveMedia!: (stream: ReturnType<typeof createMockStream>) => void
  const getDisplayMedia = navigator.mediaDevices.getDisplayMedia as ReturnType<typeof vi.fn>
  getDisplayMedia.mockImplementation(() => new Promise(resolve => { resolveMedia = resolve }))

  const startPromise = state.start()
  expect(state.statusLabel.value).toBe('画面選択中')

  app.unmount()
  const track = createMockTrack({ displaySurface: 'browser' })
  resolveMedia(createMockStream(track))
  await startPromise

  expect(track.stop).toHaveBeenCalledOnce()
  expect(state.stream.value).toBeUndefined()
})

test('ブラウザ側でトラックが終了したら終了状態に遷移し、pagehideでも停止する', async () => {
  const { state } = mountKeepAlive()
  const track = createMockTrack({
    displaySurface: 'browser',
    withCaptureHandleApi: false,
  })
  const stream = createMockStream(track)
  const getDisplayMedia = navigator.mediaDevices.getDisplayMedia as ReturnType<typeof vi.fn>
  getDisplayMedia.mockResolvedValue(stream)

  await state.start()
  expect(state.statusLabel.value).toBe('有効')

  track.dispatch('ended')
  expect(state.statusLabel.value).toBe('終了')
  expect(state.stopCount.value).toBe(1)

  const secondTrack = createMockTrack({
    displaySurface: 'browser',
    withCaptureHandleApi: false,
  })
  getDisplayMedia.mockResolvedValue(createMockStream(secondTrack))

  await state.start()
  expect(state.statusLabel.value).toBe('有効')
  for (const cb of windowListeners.get('pagehide') ?? []) cb()
  expect(state.statusLabel.value).toBe('終了')
  expect(state.stopCount.value).toBe(2)
})
