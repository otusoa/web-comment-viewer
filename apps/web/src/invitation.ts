export const rooms = [
  { role: '登壇者', path: '/rooms/1/player' },
  { role: '参加者', path: '/rooms/1/post' },
] as const

export type Room = typeof rooms[number]

export function coHostInvitation(origin: string, pin: string, expiresAt: string | null) {
  return [
    'LTだんまくんの共同ホストに招待されています。',
    '「共同ホスト」を選んでログインしてください。',
    new URL('/admin/login', origin).href,
    '共同ホスト用PIN: ' + pin,
    expiresAt ? '有効期限: ' + new Date(expiresAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }) + '（日本時間）'
      : '有効期限: この開催が終了するまで',
    '運営者以外には共有しないでください。',
  ].join('\n')
}

export function invitation(room: Room, url: string, pin?: string) {
  const lines = [`LTだんまくんに招待されています（${room.role}として）`]
  if (room.role === '参加者') lines.push('コメントをしよう！')
  if (pin) {
    const inviteUrl = new URL(url)
    inviteUrl.hash = new URLSearchParams({ pin }).toString()
    lines.push(inviteUrl.href)
  } else {
    lines.push(url)
  }
  if (pin) lines.push('', `PIN: ${pin}`)
  return lines.join('\n')
}
