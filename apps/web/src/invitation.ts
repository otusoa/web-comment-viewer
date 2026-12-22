export const rooms = [
  { role: '登壇者', path: '/rooms/1/player' },
  { role: '参加者', path: '/rooms/1/post' },
] as const

export type Room = typeof rooms[number]

export function invitation(room: Room, url: string, pin?: string) {
  const lines = [`LTだんまくんに招待されています（${room.role}として）`]
  if (room.role === '参加者') lines.push('コメントをしよう！')
  lines.push(url)
  if (pin) lines.push('', `PIN: ${pin}`)
  return lines.join('\n')
}
