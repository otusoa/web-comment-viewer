import { expect, test } from 'vitest'
import { invitation, rooms } from '../apps/web/src/invitation'

const origin = 'https://example.com'

test('登壇者用の招待文は先頭のゼロを含むPINを保持する', () => {
  const room = rooms[0]
  expect(invitation(room, origin + room.path, '012345')).toBe(
    'LTだんまくんに招待されています（登壇者として）\nhttps://example.com/rooms/1/player\n\nPIN: 012345',
  )
})

test('参加者用の招待文にコメントの案内を加え、認証無効時はPIN欄を省く', () => {
  const room = rooms[1]
  const message = 'LTだんまくんに招待されています（参加者として）\nコメントをしよう！\nhttps://example.com/rooms/1/post'
  expect(invitation(room, origin + room.path)).toBe(message)
  expect(invitation(room, origin + room.path, '654321')).toBe(message + '\n\nPIN: 654321')
})
