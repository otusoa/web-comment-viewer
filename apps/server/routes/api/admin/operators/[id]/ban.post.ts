import { and, eq, gt, isNull } from 'drizzle-orm'
import { HTTPError, defineHandler, getRouterParam } from 'h3'
import { passwordResetToken, session, user } from '../../../../../db/schema'
import { requireAdmin } from '../../../../../utils/require-admin'
import { recheckAdmins } from '../../../../../utils/socket-channels'

export default defineHandler(async (event) => {
  await requireAdmin(event)
  const targetId = getRouterParam(event, 'id')
  if (!targetId) throw new HTTPError({ status: 400 })

  const now = new Date()
  const updated = event.context.db.transaction(tx => {
    const target = tx.select({ id: user.id, role: user.role })
      .from(user)
      .where(eq(user.id, targetId))
      .get()
    if (!target || target.role !== 'operator') return false

    tx.update(user).set({ banned: true }).where(eq(user.id, targetId)).run()
    tx.delete(session).where(eq(session.userId, targetId)).run()
    tx.update(passwordResetToken)
      .set({ revokedAt: now })
      .where(and(
        eq(passwordResetToken.userId, targetId),
        isNull(passwordResetToken.usedAt),
        isNull(passwordResetToken.revokedAt),
        gt(passwordResetToken.expiresAt, now),
      ))
      .run()
    return true
  })

  if (!updated) throw new HTTPError({ status: 404 })
  await recheckAdmins()
  return { ok: true }
})
