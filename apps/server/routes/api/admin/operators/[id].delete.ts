import { eq } from 'drizzle-orm'
import { HTTPError, defineHandler, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { user } from '../../../../db/schema'
import { requireAdmin } from '../../../../utils/require-admin'
import { recheckAdmins } from '../../../../utils/socket-channels'

const bodySchema = z.object({
  confirmUsername: z.string().min(1),
})

export default defineHandler(async (event) => {
  await requireAdmin(event)
  const targetId = getRouterParam(event, 'id')
  if (!targetId) throw new HTTPError({ status: 400 })

  const raw = await readBody(event).catch(() => null)
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) throw new HTTPError({ status: 400, message: '確認用ユーザー名を入力してください' })

  const target = event.context.db
    .select({ id: user.id, role: user.role, username: user.username, displayUsername: user.displayUsername })
    .from(user)
    .where(eq(user.id, targetId))
    .get()
  if (!target || target.role !== 'operator') throw new HTTPError({ status: 404 })

  const expected = target.displayUsername ?? target.username ?? ''
  if (parsed.data.confirmUsername.toLowerCase() !== expected.toLowerCase()) {
    throw new HTTPError({ status: 400, message: '確認用ユーザー名が一致しません' })
  }

  event.context.db.delete(user).where(eq(user.id, targetId)).run()
  await recheckAdmins()
  return { ok: true }
})
