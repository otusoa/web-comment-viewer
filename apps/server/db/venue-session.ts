import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { and, eq, gt, lte, placeholder } from 'drizzle-orm'
import { HTTPError } from 'h3'
import type { openDatabase } from './index'
import { venue, venueSession } from './schema'

export const entryLifetimeSeconds = 24 * 60 * 60

export function newToken() {
  return randomBytes(32).toString('base64url')
}

export function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export function createVenueSessions(db: ReturnType<typeof openDatabase>) {
  function issue() {
    const token = newToken()
    const createdAt = new Date()
    const expiresAt = new Date(createdAt.getTime() + entryLifetimeSeconds * 1000)
    db.transaction(tx => {
      const current = tx.select({ id: venue.id, version: venue.accessVersion })
        .from(venue).where(eq(venue.isOpen, true)).get()
      if (!current) throw new HTTPError({ status: 403 })
      tx.delete(venueSession).where(lte(venueSession.expiresAt, createdAt)).run()
      tx.insert(venueSession).values({
        id: randomUUID(),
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
  const lookup = db.select({ id: venueSession.id, expiresAt: venueSession.expiresAt })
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
    return lookup.get({ hash: tokenHash(token), now: Date.now() }) ?? null
  }

  return { issue, find }
}
