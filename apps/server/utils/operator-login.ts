import { deleteCookie, getCookie, HTTPError, setCookie, type H3Event } from 'h3'
import { newToken, tokenHash } from '../db/venue-session'

const cookie = 'cp_lt_login'
const lifetime = 30 * 60
const options = {
  path: '/api', httpOnly: true, sameSite: 'lax' as const,
  secure: process.env.BETTER_AUTH_URL?.startsWith('https:'),
}

// 単一サーバー内で、両方のログイン先が同じブラウザの受付票を共有する。
const tickets = new Map<string, { expires: number; busy: boolean }>()

function keyOf(event: H3Event) {
  const token = getCookie(event, cookie)
  return token && /^[\w-]{43}$/.test(token) ? tokenHash(token) : ''
}

export function prepareLogin(event: H3Event) {
  const now = Date.now()
  const current = tickets.get(keyOf(event))
  if (current && (current.busy || current.expires > now)) return
  // 期限切れと古い未使用分を整理し、認証中の受付票は保持する。
  for (const [key, ticket] of tickets) {
    if (ticket.expires > now && tickets.size < 10000) break
    if (!ticket.busy) tickets.delete(key)
  }
  if (tickets.size >= 10000) throw new HTTPError({ status: 503 })
  const token = newToken()
  tickets.set(tokenHash(token), { expires: now + lifetime * 1000, busy: false })
  setCookie(event, cookie, token, { ...options, maxAge: lifetime })
}

export async function runLogin<T>(event: H3Event, login: () => Promise<T>) {
  const key = keyOf(event)
  const ticket = tickets.get(key)
  if (!ticket || ticket.expires <= Date.now()) throw new HTTPError({ status: 428 })
  if (ticket.busy) throw new HTTPError({ status: 409 })
  // 非同期の認証を始める前に確保し、成功した受付票は遅れて届いたリクエストにも再利用させない。
  ticket.busy = true
  try {
    const result = await login()
    if (result instanceof Response ? !result.ok : (event.res.status ?? 200) >= 400) {
      return result
    }
    tickets.delete(key)
    deleteCookie(event, cookie, options)
    return result
  } finally {
    ticket.busy = false
  }
}
