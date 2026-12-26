import { and, isNull, lte, or } from 'drizzle-orm'
import type { openDatabase } from './index'
import { operatorInvitation, passwordResetToken, coHostSession, pinAttempt, venue, venueSession } from './schema'

export const cleanupIntervalMs = 60 * 60 * 1000
// 制限に達しなかった失敗記録も、最終試行から7日以内に削除する。
const failureRetentionMs = 7 * 24 * 60 * 60 * 1000 - cleanupIntervalMs

export function cleanupVenueRecords(db: ReturnType<typeof openDatabase>, now = new Date()) {
  const cutoff = new Date(now.getTime() - failureRetentionMs)
  db.transaction(tx => {
    const retention = new Date(now.getTime() - 7 * 86400000)
    for (const table of [operatorInvitation, passwordResetToken]) {
      tx.delete(table).where(or(lte(table.usedAt, retention), lte(table.revokedAt, retention), lte(table.expiresAt, retention))).run()
    }
    tx.delete(coHostSession).where(lte(coHostSession.expiresAt, now)).run()
    tx.update(venue).set({ encryptedCoHostPin: null, coHostPinExpiresAt: null })
      .where(lte(venue.coHostPinExpiresAt, now)).run()
    tx.delete(venueSession).where(lte(venueSession.expiresAt, now)).run()
    tx.delete(pinAttempt).where(or(
      lte(pinAttempt.blockedUntil, now),
      and(isNull(pinAttempt.blockedUntil), lte(pinAttempt.updatedAt, cutoff)),
    )).run()
  })
}
