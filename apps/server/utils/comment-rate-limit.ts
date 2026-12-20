import { timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
import { HTTPError, type H3Event } from 'h3'

const intervalMs = 1000
const nextAllowedAt = new Map<string, number>()

export function getClientIp(event: H3Event): string {
  const peer = event.req.ip ?? 'unknown'
  const secret = process.env.CLOUDFLARE_ORIGIN_SECRET
  const received = event.req.headers.get('x-origin-secret')
  if (!secret || !received) return peer

  const expected = Buffer.from(secret)
  const actual = Buffer.from(received)
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return peer

  const client = event.req.headers.get('cf-connecting-ip')?.trim()
  return client && isIP(client) ? client : peer
}

export function getRateLimitKey(event: H3Event, id: string): string {
  return `${getClientIp(event)}/${id}`
}

export function enforceCommentRateLimit(event: H3Event, sessionId: string): void {
  // 会場の Wi-Fi を共有する参加者を入場セッションで区別する。
  const key = getRateLimitKey(event, sessionId)
  const now = performance.now()

  // 制限時間は一定なので、登録順に期限が切れる。
  for (const [entry, expiresAt] of nextAllowedAt) {
    if (expiresAt > now) break
    nextAllowedAt.delete(entry)
  }

  if (nextAllowedAt.has(key)) {
    event.res.headers.set('Retry-After', '1')
    throw new HTTPError({ status: 429, statusText: 'Too Many Requests' })
  }

  nextAllowedAt.set(key, now + intervalMs)
}
