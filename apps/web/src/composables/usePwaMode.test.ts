import { afterEach, expect, test, vi } from 'vitest'
import { createRenderer, defineComponent, h, type App } from 'vue'
import { usePwaMode } from './usePwaMode'

interface HostNode {
  type: string
  children: HostNode[]
  props: Record<string, unknown>
  parent?: HostNode
}

const renderer = createRenderer<HostNode, HostNode>({
  patchProp(node, key, _previous, next) {
    node.props[key] = next
  },
  insert(child, parent, anchor) {
    const anchorIndex = anchor ? parent.children.indexOf(anchor) : -1
    if (anchorIndex === -1) parent.children.push(child)
    else parent.children.splice(anchorIndex, 0, child)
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
  createText() {
    return { type: '#text', children: [], props: {} }
  },
  createComment() {
    return { type: '#comment', children: [], props: {} }
  },
  setText() {},
  setElementText(node) {
    node.children = []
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

const apps: App[] = []

function mountPwaMode() {
  let state!: ReturnType<typeof usePwaMode>
  const app = renderer.createApp(defineComponent({
    setup() {
      state = usePwaMode()
      return () => h('div')
    },
  }))
  app.mount({ type: 'root', children: [], props: {} })
  apps.push(app)
  return state
}

async function flushPromises() {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  vi.unstubAllGlobals()
})

test('通常ブラウザーでもインストール済みPWAを検出する', async () => {
  const mediaQuery = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }
  const getInstalledRelatedApps = vi.fn(async () => [{ platform: 'webapp' }])
  vi.stubGlobal('window', {
    matchMedia: vi.fn(() => mediaQuery),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })
  vi.stubGlobal('navigator', { getInstalledRelatedApps })

  const state = mountPwaMode()
  await flushPromises()

  expect(state.isPwa.value).toBe(false)
  expect(state.hasInstalledPwa.value).toBe(true)
  expect(getInstalledRelatedApps).toHaveBeenCalledOnce()
})

test('appinstalledイベントでインストール完了状態を通知する', () => {
  const mediaQuery = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }
  const listeners = new Map<string, EventListener>()
  vi.stubGlobal('window', {
    matchMedia: vi.fn(() => mediaQuery),
    addEventListener: vi.fn((type: string, listener: EventListener) => {
      listeners.set(type, listener)
    }),
    removeEventListener: vi.fn(),
  })
  vi.stubGlobal('navigator', {})

  const state = mountPwaMode()
  expect(state.hasInstalledPwa.value).toBe(false)
  listeners.get('appinstalled')?.(new Event('appinstalled'))
  expect(state.hasInstalledPwa.value).toBe(true)
  expect(state.installationCompleted.value).toBe(true)
})
