import { afterEach, expect, test, vi } from 'vitest'
import { commentAvailability, postComment, prepareEmergency } from './emergency'

const open = {
  accessVersion: 0, revision: 1, isOpen: true, pinEnabled: false,
  openedAt: '2026-12-26T00:00:00Z', commentsPaused: false,
}

afterEach(() => { vi.unstubAllGlobals() })

test.each(['pause', 'resume', 'clear'] as const)('%s の確認中に開催が切り替わったら実行しない', action => {
  const venue = { ...open, commentsPaused: action === 'resume' }
  const pending = prepareEmergency(action, venue)
  expect(pending.isCurrent(venue)).toBe(true)
  venue.isOpen = false
  expect(pending.isCurrent(venue)).toBe(false)
  venue.accessVersion++
  venue.isOpen = true
  expect(pending.accessVersion).toBe(0)
  expect(pending.isCurrent(venue)).toBe(false)
})

test('受付状態が未確定なら下書きは編集でき、権限によらず送信できない', () => {
  for (const privileged of [true, false]) {
    expect(commentAvailability(undefined, privileged)).toEqual({ paused: false, canSend: false })
  }
})

test('再開後に届いた停止エラーは送信失敗の理由だけを伝える', async () => {
  let respond!: (response: Response) => void
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { respond = resolve })))
  const status = { ...open }
  const draft = { text: '下書き' }
  const submission = postComment(draft)
  status.commentsPaused = true
  expect(commentAvailability(status, false)).toEqual({ paused: true, canSend: false })
  expect(commentAvailability(status, true).canSend).toBe(true)
  status.commentsPaused = false
  respond(Response.json({ data: { code: 'COMMENTS_PAUSED' } }, { status: 409 }))
  expect((await submission).error).toBe('投稿が一時停止されていたため、送信できませんでした。')
  expect(commentAvailability(status, false).canSend).toBe(true)
  expect(draft.text).toBe('下書き')
  expect(fetch).toHaveBeenCalledTimes(1)
})
