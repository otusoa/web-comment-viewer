import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRenderer, defineComponent, h, type App } from 'vue'
import { useTurnstile } from './useTurnstile'

interface HostNode {
  type: string
  children: HostNode[]
  props: Record<string, unknown>
  parent?: HostNode
  text?: string
}

interface TurnstileCallbacks {
  callback: (token: string) => void
  'before-interactive-callback': () => void
  'expired-callback': () => void
}

const renderer = createRenderer<HostNode, HostNode>({
  patchProp(node, key, _previous, next) {
    node.props[key] = next
  },
  insert(child, parent, anchor) {
    if (child.parent) {
      const previousIndex = child.parent.children.indexOf(child)
      if (previousIndex !== -1) child.parent.children.splice(previousIndex, 1)
    }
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

const apps: App[] = []
let callbacks: TurnstileCallbacks

function mountTurnstile() {
  let state!: ReturnType<typeof useTurnstile>
  const update = vi.fn()
  const app = renderer.createApp(defineComponent({
    setup() {
      state = useTurnstile('room_entry', update)
      return () => h('div', { ref: state.element })
    },
  }))
  app.mount({ type: 'root', children: [], props: {} })
  apps.push(app)
  return { state, update }
}

async function flushPromises() {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

beforeEach(() => {
  vi.useFakeTimers()
  callbacks = undefined as unknown as TurnstileCallbacks
  const turnstile = {
    render: vi.fn((_element: unknown, options: TurnstileCallbacks) => {
      callbacks = options
      return 'widget-id'
    }),
    remove: vi.fn(),
  }
  vi.stubGlobal('window', {
    setTimeout,
    clearTimeout,
    turnstile,
  })
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    json: async () => ({ enabled: true, siteKey: 'site-key' }),
  })))
})

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('待機が続いたときだけ表示し、操作が必要なら停止する', async () => {
  const { state } = mountTurnstile()
  await flushPromises()

  vi.advanceTimersByTime(399)
  expect(state.checking.value).toBe(false)
  vi.advanceTimersByTime(1)
  expect(state.checking.value).toBe(true)

  callbacks['before-interactive-callback']()
  expect(state.checking.value).toBe(false)
  expect(state.message.value).toBe('セキュリティチェックを完了してください。')
})

test('操作要求が遅延表示前に来たら、バーを後から表示しない', async () => {
  const { state } = mountTurnstile()
  await flushPromises()

  vi.advanceTimersByTime(399)
  callbacks['before-interactive-callback']()
  vi.advanceTimersByTime(1)

  expect(state.checking.value).toBe(false)
})

test('期限切れでは再確認中に戻り、検証完了で停止する', async () => {
  const { state, update } = mountTurnstile()
  await flushPromises()

  callbacks['expired-callback']()
  expect(state.checking.value).toBe(false)
  expect(update).toHaveBeenLastCalledWith(null)
  vi.advanceTimersByTime(400)
  expect(state.checking.value).toBe(true)

  callbacks.callback('verified-token')
  expect(state.checking.value).toBe(false)
  expect(update).toHaveBeenLastCalledWith('verified-token')
})
