import { and, eq, isNull } from 'drizzle-orm'
import { HTTPError, defineHandler, getRouterParam } from 'h3'
import { passwordResetToken } from '../../../../db/schema'
import { requireAdmin } from '../../../../utils/require-admin'

export default defineHandler(async (event) => {
  await requireAdmin(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw new HTTPError({ status: 400 })
  const now = new Date()
  const result = event.context.db
    .update(passwordResetToken)
    .set({ revokedAt: now })
    .where(and(
      eq(passwordResetToken.id, id),
      isNull(passwordResetToken.usedAt),
      isNull(passwordResetToken.revokedAt),
    ))
    .run()
  if (result.changes === 0) throw new HTTPError({ status: 404 })
  return { ok: true }
})
