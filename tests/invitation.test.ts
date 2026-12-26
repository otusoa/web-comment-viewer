import { expect, test } from 'vitest'
import { coHostInvitation, invitation, rooms } from '../apps/web/src/invitation'

const origin = 'https://example.com'

test('開催限定の招待文は終了条件を明記する', () => {
  expect(coHostInvitation(origin, 'ABCDEFGH2345', null)).toContain('有効期限: この開催が終了するまで')
})

test('共同ホストの招待文には専用PINと日本時間の期限を載せ、URLには含めない', () => {
  const text = coHostInvitation(origin, 'ABCDEFGH2345', '2026-12-24T06:00:00Z')
  expect(text.split('\n')[2]).toBe(origin + '/admin/login')
  expect(text).toContain('共同ホスト用PIN: ABCDEFGH2345')
  expect(text).toContain('15:00:00（日本時間）')
})

test('登壇者用の招待文は先頭のゼロを含むPINを保持する', () => {
  const room = rooms[0]
  expect(invitation(room, origin + room.path, '012345')).toBe(
    'LTだんまくんに招待されています（登壇者として）\nhttps://example.com/rooms/1/player#pin=012345\n\nPIN: 012345',
  )
})

test('参加者用の招待文にコメントの案内を加え、認証無効時はPIN欄を省く', () => {
  const room = rooms[1]
  const message = 'LTだんまくんに招待されています（参加者として）\nコメントをしよう！\nhttps://example.com/rooms/1/post'
  expect(invitation(room, origin + room.path)).toBe(message)
  expect(invitation(room, origin + room.path, '654321')).toBe(message + '#pin=654321\n\nPIN: 654321')
})
