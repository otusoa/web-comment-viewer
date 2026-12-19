import { isIP } from 'node:net'
import { createError, getRequestHeader, setResponseHeader, type H3Event } from 'h3'

const intervalMs = 1000
const nextAllowedAt = new Map<string, number>()

export function getClientIp(event: H3Event): string {
  const peer = event.node.req.socket.remoteAddress ?? 'unknown'
  const trustedProxy = process.env.TRUSTED_PROXY_IP
  if (!trustedProxy || !isIP(trustedProxy) || peer !== trustedProxy) {
    return peer
  }

  // 直前のプロキシが末尾に追加したアドレスだけを使う。
  const forwarded = getRequestHeader(event, 'x-forwarded-for')?.split(',').at(-1)?.trim()
  return forwarded && isIP(forwarded) ? forwarded : peer
}

export function enforceCommentRateLimit(event: H3Event): void {
  const ip = getClientIp(event)
  const now = performance.now()

  // 制限時間は一定なので、登録順に期限が切れる。
  for (const [address, expiresAt] of nextAllowedAt) {
    if (expiresAt > now) break
    nextAllowedAt.delete(address)
  }

  if (nextAllowedAt.has(ip)) {
    setResponseHeader(event, 'Retry-After', 1)
    throw createError({ statusCode: 429, statusMessage: 'Too Many Requests' })
  }

  nextAllowedAt.set(ip, now + intervalMs)
}
