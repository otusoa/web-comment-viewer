import { eq } from 'drizzle-orm'
import { HTTPError, defineHandler, getRouterParam } from 'h3'
import { user } from '../../../../../db/schema'
import { requireAdmin } from '../../../../../utils/require-admin'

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

  event.context.db.update(user).set({ banned: false }).where(eq(user.id, targetId)).run()
  return { ok: true }
})
