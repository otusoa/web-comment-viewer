import { eq } from 'drizzle-orm'
import { HTTPError, defineHandler, getRouterParam } from 'h3'
import { session, user } from '../../../../../db/schema'
import { requireAdmin } from '../../../../../utils/require-admin'
import { recheckAdmins } from '../../../../../utils/socket-channels'

export default defineHandler(async (event) => {
  await requireAdmin(event)
  const targetId = getRouterParam(event, 'id')
  if (!targetId) throw new HTTPError({ status: 400 })

  const target = event.context.db
    .select({ id: user.id, role: user.role })
    .from(user)
    .where(eq(user.id, targetId))
    .get()
  if (!target || target.role !== 'operator') throw new HTTPError({ status: 404 })

  const result = event.context.db.delete(session).where(eq(session.userId, targetId)).run()
  await recheckAdmins()
  return { ok: true, revokedCount: result.changes }
})
