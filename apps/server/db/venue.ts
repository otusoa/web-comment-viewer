import { and, eq } from 'drizzle-orm'
import { HTTPError } from 'h3'
import type { AdminPin, AdminVenue, OperatorRole, UpdateVenueRequest } from 'shared'
import { createPinCipher } from '../utils/venue-pin'
import { logger } from '../utils/logger'
import { clearComments } from '../utils/comment-store'
import { broadcastCommentsClear, broadcastVenueState, revokeCoHosts, revokeVenueSockets } from '../utils/socket-channels'
import type { openDatabase } from './index'
import { coHostSession, pinAttempt, venue, venueSession } from './schema'
import { verifyPin } from './pin-attempt'
import { createVenueSessions } from './venue-session'
import { createCoHosts } from './co-host'
import { statsChanged } from '../utils/stats-events'

type Database = ReturnType<typeof openDatabase>
const venueId = '1'

export function getVenue(db: Database) {
  const state = db.select().from(venue).where(eq(venue.id, venueId)).get()
  if (!state) throw new Error('発表場の設定が見つかりません')
  return state
}

export function initializeVenue(db: Database) {
  // 初回だけスキーマの既定値を使い、再起動時は更新日時や入場権限の世代も維持する。
  const result = db.insert(venue).values({ id: venueId })
    .onConflictDoNothing({ target: venue.id }).run()
  const { isOpen, pinEnabled } = getVenue(db)
  return { created: result.changes === 1, isOpen, pinEnabled }
}

function settings(state: typeof venue.$inferSelect): AdminVenue {
  const { isOpen, pinEnabled, commentsPaused, accessVersion, revision, openedAt } = state
  return { isOpen, pinEnabled, commentsPaused, accessVersion, revision, openedAt: openedAt?.toISOString() ?? null }
}

export function createVenueService(db: Database) {
  const cipher = createPinCipher()
  const saved = getVenue(db)
  // 鍵の取り違えで開催中の PIN を上書きしないよう起動時にも確認する。
  if (saved.encryptedPin !== null) cipher.reveal(saved.encryptedPin)

  function reveal(): AdminPin {
    const { encryptedPin, revision } = getVenue(db)
    if (!encryptedPin) throw new HTTPError({ status: 409, message: '開催されていません' })
    return { pin: cipher.reveal(encryptedPin), revision }
  }

  function change(input: UpdateVenueRequest, regenerate = false, requestId?: string, actor?: { actorId?: string; actorRole: OperatorRole }) {
    const current = getVenue(db)
    const conflict = () => new HTTPError({ status: 409, message: '設定を再取得してください' })
    if (current.revision !== input.revision) throw conflict()
    const isOpen = input.isOpen ?? current.isOpen
    const pinEnabled = input.pinEnabled ?? current.pinEnabled
    if (regenerate && !current.isOpen) throw new HTTPError({ status: 409, message: '開催されていません' })
    if (!regenerate && current.isOpen === isOpen && current.pinEnabled === pinEnabled) return settings(current)

    const opening = !current.isOpen && isOpen
    const closing = current.isOpen && !isOpen
    const endHosts = closing && current.encryptedCoHostPin !== null && current.coHostPinExpiresAt === null
    const revoke = closing || regenerate || (current.isOpen && !current.pinEnabled && pinEnabled)
    let encryptedPin = current.encryptedPin
    if (closing) encryptedPin = null
    if (opening) encryptedPin = cipher.issue()
    if (regenerate) encryptedPin = cipher.issue(reveal().pin)

    // 状態変更と参加者の一括失効を同時に確定する。
    const updated = db.transaction(tx => {
      const row = tx.update(venue).set({
        isOpen, pinEnabled, encryptedPin,
        ...(opening || closing ? { commentsPaused: false } : {}),
        ...(endHosts && {
          encryptedCoHostPin: null,
          coHostAccessVersion: current.coHostAccessVersion + 1,
        }),
        openedAt: opening ? new Date() : closing ? null : current.openedAt,
        revision: current.revision + 1,
        accessVersion: current.accessVersion + Number(revoke),
      }).where(and(eq(venue.id, venueId), eq(venue.revision, input.revision))).returning().get()
      if (!row) throw conflict()
      if (endHosts) tx.delete(coHostSession).where(eq(coHostSession.venueId, venueId)).run()
      if (revoke) tx.delete(venueSession).where(eq(venueSession.venueId, venueId)).run()
      if (closing) tx.delete(pinAttempt).where(eq(pinAttempt.purpose, 'entry')).run()
      return settings(row)
    })
    if (endHosts) revokeCoHosts()
    if (closing) clearComments()
    if (revoke) {
      revokeVenueSockets(closing
        ? { type: 'venue.closed' }
        : { type: 'venue.reauth', reason: regenerate ? 'pin.regenerated' : 'pin.enabled' })
    }
    if (current.isOpen !== isOpen || current.pinEnabled !== pinEnabled) broadcastVenueState(updated)
    statsChanged()
    logger.info({ event: 'venue.updated', ...updated, regenerate, revoke, requestId, ...actor }, '発表場の設定を更新しました')
    return updated
  }

  function requireCurrentVenue(accessVersion: number) {
    const current = getVenue(db)
    if (!current.isOpen || current.accessVersion !== accessVersion) {
      throw new HTTPError({ status: 409, message: '開催状態が変わりました' })
    }
    return current
  }

  return {
    setCommentsPaused(accessVersion: number, commentsPaused: boolean, actor: { actorId?: string; actorRole: OperatorRole }, requestId?: string) {
      const current = requireCurrentVenue(accessVersion)
      const changed = current.commentsPaused !== commentsPaused
      const updated = changed ? db.update(venue).set({ commentsPaused, revision: current.revision + 1 })
        .where(and(eq(venue.id, venueId), eq(venue.revision, current.revision))).returning().get() : current
      if (!updated) throw new HTTPError({ status: 409 })
      const result = settings(updated)
      if (changed) {
        broadcastVenueState(result)
        statsChanged()
      }
      logger.info({ event: 'comments.acceptance_updated', ...actor, commentsPaused, changed, requestId }, 'コメント受付の変更を要求しました')
      return result
    },
    clearDanmaku(accessVersion: number, actor: { actorId?: string; actorRole: OperatorRole }, requestId?: string) {
      requireCurrentVenue(accessVersion)
      broadcastCommentsClear()
      logger.info({ event: 'comments.cleared', ...actor, requestId }, '弾幕を消去しました')
      return { ok: true }
    },
    sessions: createVenueSessions(db),
    coHosts: createCoHosts(db, () => getVenue(db)),
    settings: () => settings(getVenue(db)),
    statsSettings() {
      const state = getVenue(db)
      const expiry = state.coHostPinExpiresAt
      const active = state.encryptedCoHostPin && (expiry ? expiry.getTime() > Date.now() : state.isOpen)
      return {
        venue: settings(state),
        coHostExpiresAt: active ? expiry?.toISOString() ?? 'untilClose' : null,
      }
    },
    update: (input: UpdateVenueRequest, requestId?: string, actor?: { actorId?: string; actorRole: OperatorRole }) => change(input, false, requestId, actor),
    regenerate: (revision: number, requestId?: string, actor?: { actorId?: string; actorRole: OperatorRole }) => change({ revision }, true, requestId, actor),
    verifyPin: (key: string, input?: string) => verifyPin(db, key, input, () => reveal().pin),
    reveal,
  }
}

declare module 'h3' {
  interface H3EventContext {
    venue: ReturnType<typeof createVenueService>
  }
}
