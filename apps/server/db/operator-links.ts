import { randomUUID } from 'node:crypto'
import { and, eq, gt, isNull, ne } from 'drizzle-orm'
import { HTTPError } from 'h3'
import type { Database, Transaction } from './admin'
import { createCredentialUser } from './admin'
import { account, operatorInvitation as invite, passwordResetToken as reset, session, user } from './schema'
import { newToken, tokenHash } from './venue-session'

type Link = typeof invite | typeof reset
type Store = Database | Transaction

export function active(table: Link) {
  return and(isNull(table.usedAt), isNull(table.revokedAt), gt(table.expiresAt, new Date()))
}

export function revokeReset(tx: Store, id: string) {
  tx.update(reset).set({ revokedAt: new Date() }).where(and(eq(reset.userId, id), active(reset))).run()
}

export function operator(db: Store, id: string) {
  const target = db.select().from(user).where(and(eq(user.id, id), eq(user.role, 'operator'))).get()
  if (!target) throw new HTTPError({ status: 404 })
  return target
}

export function issueLink(db: Database, hours: number, userId?: string) {
  const token = newToken()
  const createdAt = new Date()
  const data = {
    id: randomUUID(), createdAt, tokenHash: tokenHash(token),
    expiresAt: new Date(createdAt.getTime() + (userId ? 1 : hours) * 3600000),
  }
  db.transaction(tx => {
    if (userId) {
      if (operator(tx, userId).banned) throw new HTTPError({ status: 409 })
      revokeReset(tx, userId)
      tx.insert(reset).values({ ...data, userId }).run()
    } else {
      if (tx.select({ id: invite.id }).from(invite).where(active(invite)).limit(10).all().length >= 10)
        throw new HTTPError({ status: 409 })
      tx.insert(invite).values(data).run()
    }
  }, { behavior: 'immediate' })
  return { path: '/operator/' + (userId ? 'reset' : 'register') + '#token=' + token }
}

export function validLink(db: Store, kind: 'register' | 'reset', hash: string) {
  if (kind === 'register') {
    return !!db.select().from(invite).where(and(eq(invite.tokenHash, hash), active(invite))).get()
  }
  return !!db.select().from(reset).innerJoin(user, eq(user.id, reset.userId))
    .where(and(eq(reset.tokenHash, hash), active(reset), eq(user.role, 'operator'), eq(user.banned, false))).get()
}

export function changePassword(tx: Transaction, id: string, password: string, keep?: string) {
  if (operator(tx, id).banned) throw new HTTPError({ status: 409 })
  const result = tx.update(account).set({ password })
    .where(and(eq(account.userId, id), eq(account.providerId, 'credential'))).run()
  if (result.changes !== 1) throw new HTTPError({ status: 500 })
  revokeReset(tx, id)
  tx.delete(session).where(and(eq(session.userId, id), keep ? ne(session.id, keep) : undefined)).run()
}

export function consume(db: Database, hash: string, password: string, profile?: { username: string; name: string }) {
  return db.transaction(tx => {
    const table = profile ? invite : reset
    const row = tx.update(table).set({ usedAt: new Date() })
      .where(and(eq(table.tokenHash, hash), active(table))).returning().get()
    if (!row) throw new HTTPError({ status: 410 })
    if (profile) {
      if (tx.select().from(user).where(eq(user.username, profile.username.toLowerCase())).get())
        throw new HTTPError({ status: 422 })
      createCredentialUser(tx, randomUUID(), profile.name, profile.username, password)
      return
    }
    const target = tx.select().from(reset).where(eq(reset.id, row.id)).get()!
    changePassword(tx, target.userId, password)
    return target.userId
  }, { behavior: 'immediate' })
}
