import { and, gt, isNull } from 'drizzle-orm'
import { defineHandler } from 'h3'
import { operatorInvitation } from '../../../db/schema'
import { requireAdmin } from '../../../utils/require-admin'

export default defineHandler(async (event) => {
  await requireAdmin(event)
  const now = new Date()
  const result = event.context.db
    .update(operatorInvitation)
    .set({ revokedAt: now })
    .where(and(
      isNull(operatorInvitation.usedAt),
      isNull(operatorInvitation.revokedAt),
      gt(operatorInvitation.expiresAt, now),
    ))
    .run()
  return { revokedCount: result.changes }
})
