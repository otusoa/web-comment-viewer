import { randomUUID } from 'node:crypto'
import { and, eq, gt, isNotNull, isNull, or } from 'drizzle-orm'
import { HTTPError } from 'h3'
import { createPinCipher } from '../utils/venue-pin'
import { revokeCoHosts } from '../utils/socket-channels'
import { statsChanged } from '../utils/stats-events'
import { logger } from '../utils/logger'
import type { openDatabase } from './index'
import { coHostSession, venue } from './schema'
import { verifyPin, type CoHostKeys } from './pin-attempt'
import { newToken, tokenHash } from './venue-session'

export function createCoHosts(db: ReturnType<typeof openDatabase>, read: () => typeof venue.$inferSelect) {
  const cipher = createPinCipher(true)

  function reveal() {
    const { revision, encryptedCoHostPin, coHostPinExpiresAt, isOpen } = read()
    if (!encryptedCoHostPin || (coHostPinExpiresAt ? coHostPinExpiresAt.getTime() <= Date.now() : !isOpen)) {
      return { revision, pin: null, expiresAt: null }
    }
    return { revision, pin: cipher.reveal(encryptedCoHostPin), expiresAt: coHostPinExpiresAt }
  }
  reveal()

  function change(revision: number, hours: number | 'untilClose' | null, requestId?: string, actor?: { actorId?: string; actorRole: 'admin' | 'operator' | 'cohost' }) {
    db.transaction(tx => {
      const current = read()
      if (current.revision !== revision || (hours === 'untilClose' && !current.isOpen)) {
        throw new HTTPError({ status: 409 })
      }
      const row = tx.update(venue).set({
        encryptedCoHostPin: hours ? cipher.issue(reveal().pin ?? undefined) : null,
        coHostPinExpiresAt: typeof hours === 'number' ? new Date(Date.now() + hours * 3600000) : null,
        coHostAccessVersion: current.coHostAccessVersion + 1,
        revision: revision + 1,
      }).where(and(eq(venue.id, current.id), eq(venue.revision, revision))).returning().get()
      if (!row) throw new HTTPError({ status: 409 })
      tx.delete(coHostSession).run()
    })
    revokeCoHosts()
    statsChanged()
    logger.info({ event: 'cohost.changed', hours, requestId, ...actor }, '共同ホストの認証設定を更新しました')
    return reveal()
  }

  function login(keys: CoHostKeys, input: string, version: number, requestId?: string) {
    const state = read()
    if (state.coHostAccessVersion !== version) throw new HTTPError({ status: 409 })
    const result = verifyPin(db, keys, input, () => reveal().pin)
    if (result.code !== 'OK') return result
    const expiresAt = state.coHostPinExpiresAt
    if (expiresAt ? expiresAt.getTime() <= Date.now() : !state.isOpen) throw new HTTPError({ status: 401 })
    const token = newToken()
    db.insert(coHostSession).values({
      id: randomUUID(), tokenHash: tokenHash(token), venueId: state.id, accessVersion: version, expiresAt,
    }).run()
    logger.info({ event: 'cohost.login', requestId }, '共同ホストがログインしました')
    return { code: 'OK', token, expiresAt } as const
  }

  function find(token?: string) {
    if (!token || !/^[\w-]{43}$/.test(token)) return
    const now = new Date()
    return db.select({ id: coHostSession.id, expiresAt: coHostSession.expiresAt })
      .from(coHostSession).innerJoin(venue, eq(venue.id, coHostSession.venueId))
      .where(and(eq(coHostSession.tokenHash, tokenHash(token)),
        eq(coHostSession.accessVersion, venue.coHostAccessVersion),
        isNotNull(venue.encryptedCoHostPin),
        or(
          and(gt(coHostSession.expiresAt, now), gt(venue.coHostPinExpiresAt, now)),
          and(isNull(coHostSession.expiresAt), isNull(venue.coHostPinExpiresAt), eq(venue.isOpen, true)),
        ))).get()
  }

  function logout(id: string, requestId?: string) {
    db.delete(coHostSession).where(eq(coHostSession.id, id)).run()
    revokeCoHosts(id)
    logger.info({ event: 'cohost.logout', requestId }, '共同ホストがログアウトしました')
  }

  return { reveal, change, login, find, logout, version: () => read().coHostAccessVersion }
}
