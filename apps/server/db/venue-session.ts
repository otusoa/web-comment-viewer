import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { and, eq, gt, lte, placeholder } from 'drizzle-orm'
import { HTTPError } from 'h3'
import type { openDatabase } from './index'
import type { OperatorRole } from 'shared'
import { session, user, coHostSession, venue, venueSession } from './schema'

export const entryLifetimeSeconds = 24 * 60 * 60

export function newToken() {
  return randomBytes(32).toString('base64url')
}

export function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export function createVenueSessions(db: ReturnType<typeof openDatabase>) {
  function sourceExpiry(role: string, id: string, userId?: string | null) {
    if (role === 'cohost') {
      const host = db.select({ expires: coHostSession.expiresAt, open: venue.isOpen })
        .from(coHostSession).innerJoin(venue, eq(venue.id, coHostSession.venueId))
        .where(and(eq(coHostSession.id, id), eq(coHostSession.accessVersion, venue.coHostAccessVersion))).get()
      if (!host) return
      if (!host.expires) return host.open ? Infinity : undefined
      return host.expires.getTime() > Date.now() ? host.expires.getTime() : undefined
    }
    if (!userId || (role !== 'admin' && role !== 'operator')) return
    return db.select({ expires: session.expiresAt }).from(session).innerJoin(user, eq(user.id, session.userId))
      .where(and(eq(session.id, id), eq(user.id, userId), eq(user.role, role),
        eq(user.banned, false), gt(session.expiresAt, new Date()))).get()?.expires.getTime()
  }

  function issue(method: OperatorRole | 'pin' | 'disabled' = 'pin', sourceId?: string, sourceUser?: string) {
    if (method !== 'pin' && method !== 'disabled' && (!sourceId || !sourceExpiry(method, sourceId, sourceUser))) {
      throw new HTTPError({ status: 401 })
    }
    const token = newToken()
    const createdAt = new Date()
    const expiresAt = new Date(createdAt.getTime() + entryLifetimeSeconds * 1000)
    db.transaction(tx => {
      const current = tx.select({ id: venue.id, version: venue.accessVersion })
        .from(venue).where(eq(venue.isOpen, true)).get()
      if (!current) throw new HTTPError({ status: 403 })
      tx.delete(venueSession).where(lte(venueSession.expiresAt, createdAt)).run()
      tx.insert(venueSession).values({
        id: randomUUID(), method, sourceId, sourceUser,
        tokenHash: tokenHash(token),
        venueId: current.id,
        accessVersion: current.version,
        createdAt,
        expiresAt,
      }).run()
    })
    return token
  }

  // SQL だけを再利用し、開催状態・入場権限・有効期限は毎回確認する。
  const lookup = db.select({ method: venueSession.method, sourceId: venueSession.sourceId,
    sourceUser: venueSession.sourceUser, id: venueSession.id, expiresAt: venueSession.expiresAt,
    commentsPaused: venue.commentsPaused })
    .from(venueSession)
    .innerJoin(venue, eq(venue.id, venueSession.venueId))
    .where(and(
      eq(venueSession.tokenHash, placeholder('hash')),
      eq(venue.isOpen, true),
      eq(venueSession.accessVersion, venue.accessVersion),
      gt(venueSession.expiresAt, placeholder('now')),
    )).prepare()

  function find(token: string | undefined) {
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null
    const row = lookup.get({ hash: tokenHash(token), now: Date.now() })
    if (!row) return null
    const { method, sourceId, sourceUser, id, expiresAt, commentsPaused } = row
    if (!sourceId) return method === 'pin' || method === 'disabled' ? { id, expiresAt, commentsPaused } : null
    const expiry = sourceExpiry(method, sourceId, sourceUser)
    if (!expiry) return null
    return { id, expiresAt: new Date(Math.min(expiry, expiresAt.getTime())), sourceId, method, sourceUser, commentsPaused }
  }

  return { issue, find, sourceExpiry }
}
