import { eq } from 'drizzle-orm'
import { HTTPError, defineHandler, readBody } from 'h3'
import { normalizeDisplayName } from 'shared'
import { z } from 'zod'
import { user } from '../../../../db/schema'
import { requireAccountOperator } from '../../../../utils/require-admin'

const bodySchema = z.object({
  displayName: z.string(),
})

export default defineHandler(async (event) => {
  const role = await requireAccountOperator(event)
  if (role !== 'operator') {
    throw new HTTPError({ status: 403, message: '管理者の表示名は環境変数で管理されています' })
  }
  const userId = event.context.operatorAuth?.userId
  if (!userId) throw new HTTPError({ status: 401 })

  const raw = await readBody(event).catch(() => null)
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) throw new HTTPError({ status: 400 })

  const normalized = normalizeDisplayName(parsed.data.displayName)
  if (!normalized) {
    throw new HTTPError({ status: 400, message: '表示名は1〜50文字（制御文字・改行不可）で入力してください。' })
  }

  event.context.db.update(user)
    .set({ name: normalized })
    .where(eq(user.id, userId))
    .run()

  return { ok: true, displayName: normalized }
})
