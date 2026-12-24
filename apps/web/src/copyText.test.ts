import { afterEach, expect, test, vi } from 'vitest'
import { copyText } from './copyText'

afterEach(() => { vi.unstubAllGlobals() })

test('Clipboard APIがある場合は直接コピーする', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  expect(await copyText('招待文')).toBe(true)
  expect(writeText).toHaveBeenCalledWith('招待文')
})

test.each(['success', 'denied', 'error'])('HTTPで選択範囲をコピーし一時欄を削除する %s', async outcome => {
  class Element {
    focus = vi.fn()
  }
  const previous = new Element()
  const field = { ...new Element(), style: {}, select: vi.fn(), remove: vi.fn(), value: '' }
  const text = '共同ホストの招待文\n有効期限: この開催が終了するまで'
  const execCommand = vi.fn(() => {
    if (outcome === 'error') throw new Error()
    return outcome === 'success'
  })
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('HTMLElement', Element)
  vi.stubGlobal('document', {
    activeElement: previous, createElement: () => field, body: { append: vi.fn() }, execCommand,
  })
  expect(await copyText(text)).toBe(outcome === 'success')
  expect(field.value).toBe(text)
  expect(field.select).toHaveBeenCalledOnce()
  expect(execCommand).toHaveBeenCalledWith('copy')
  expect(field.remove).toHaveBeenCalledOnce()
  expect(previous.focus).toHaveBeenCalledOnce()
})
