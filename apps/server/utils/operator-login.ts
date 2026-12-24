import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { deleteCookie, getCookie, HTTPError, setCookie, type H3Event } from 'h3'
import { newToken } from '../db/venue-session'

const cookie = 'cp_lt_login'
const lifetime = 30 * 60
const options = {
  path: '/api', httpOnly: true, sameSite: 'lax' as const,
  secure: process.env.BETTER_AUTH_URL?.startsWith('https:'),
}

// 使用済み記録が消える再起動時に、以前の受付票もまとめて無効にする。
const signingKey = randomBytes(32)
const tickets = new Map<string, 'busy' | 'used'>()

function sign(payload: string) {
  return createHmac('sha256', signingKey).update(payload).digest('base64url')
}

function readTicket(event: H3Event) {
  const value = getCookie(event, cookie)
  if (!value) return
  const match = /^(\d{13})\.([\w-]{43})\.([\w-]{43})$/.exec(value)
  if (!match) return
  const [, timestamp, id, signature] = match
  const expires = Number(timestamp)
  if (expires <= Date.now()) return
  const expected = sign(timestamp + '.' + id)
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return
  return { id, expires }
}

export function prepareLogin(event: H3Event) {
  const current = readTicket(event)
  if (current && tickets.get(current.id) !== 'used') return
  // 発行時はサーバーに保存せず、期限とランダムなIDをまとめて署名する。
  const payload = (Date.now() + lifetime * 1000) + '.' + newToken()
  setCookie(event, cookie, payload + '.' + sign(payload), { ...options, maxAge: lifetime })
}

export async function runLogin<T>(event: H3Event, login: () => Promise<T>) {
  const ticket = readTicket(event)
  if (!ticket) throw new HTTPError({ status: 428 })
  const { id, expires } = ticket
  const state = tickets.get(id)
  if (state === 'used') throw new HTTPError({ status: 428 })
  if (state === 'busy') throw new HTTPError({ status: 409 })

  // 認証開始前に確保し、失敗時は同じ受付票で再試行できるようにする。
  tickets.set(id, 'busy')
  try {
    const result = await login()
    if (result instanceof Response ? !result.ok : (event.res.status ?? 200) >= 400) return result
    tickets.set(id, 'used')
    setTimeout(() => tickets.delete(id), Math.max(0, expires - Date.now())).unref()
    deleteCookie(event, cookie, options)
    return result
  } finally {
    if (tickets.get(id) === 'busy') tickets.delete(id)
  }
}
