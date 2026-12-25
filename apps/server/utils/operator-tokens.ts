import { createHash, randomBytes } from 'node:crypto'
import { lt, or } from 'drizzle-orm'
import type { TokenStatus } from 'shared'
import type { openDatabase } from '../db'
import { operatorInvitation, passwordResetToken } from '../db/schema'

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000 // 7日

export function generateOpaqueToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url')
  const tokenHash = hashOpaqueToken(token)
  return { token, tokenHash }
}

export function hashOpaqueToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function getTokenStatus(
  row: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date },
  now = new Date(),
): TokenStatus {
  if (row.usedAt) return 'used'
  if (row.revokedAt) return 'revoked'
  if (row.expiresAt <= now) return 'expired'
  return 'active'
}

export function cleanupExpiredTokens(db: ReturnType<typeof openDatabase>, now = new Date()): void {
  const cutoff = new Date(now.getTime() - RETENTION_MS)
  db.delete(operatorInvitation)
    .where(or(
      lt(operatorInvitation.usedAt, cutoff),
      lt(operatorInvitation.revokedAt, cutoff),
      lt(operatorInvitation.expiresAt, cutoff),
    ))
    .run()
  db.delete(passwordResetToken)
    .where(or(
      lt(passwordResetToken.usedAt, cutoff),
      lt(passwordResetToken.revokedAt, cutoff),
      lt(passwordResetToken.expiresAt, cutoff),
    ))
    .run()
}

// 5分間のレート制限（インメモリ、存在しないトークンの永続レコードを作らない）
const WINDOW_MS = 5 * 60 * 1000
const ipHits = new Map<string, number[]>()
const tokenHits = new Map<string, number[]>()

function checkBucket(map: Map<string, number[]>, key: string, limit: number, now: number): boolean {
  const cutoff = now - WINDOW_MS
  const list = (map.get(key) ?? []).filter(t => t > cutoff)
  if (list.length >= limit) {
    map.set(key, list)
    return false
  }
  list.push(now)
  map.set(key, list)
  if (map.size > 10_000) {
    for (const [k, v] of map) {
      if (v.every(t => t <= cutoff)) map.delete(k)
    }
  }
  return true
}

export function checkTokenRateLimit(
  kind: 'verify' | 'execute',
  ip: string,
  tokenHash: string,
  now = Date.now(),
): boolean {
  const ipLimit = kind === 'verify' ? 60 : 30
  const tokenLimit = kind === 'verify' ? 10 : 5
  return checkBucket(ipHits, `${kind}:${ip}`, ipLimit, now) &&
    checkBucket(tokenHits, `${kind}:${tokenHash}`, tokenLimit, now)
}
