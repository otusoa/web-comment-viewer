import { and, eq, gt, isNull, ne } from 'drizzle-orm'
import { HTTPError, defineHandler, readBody } from 'h3'
import { validatePassword } from 'shared'
import { z } from 'zod'
import { account, passwordResetToken, session } from '../../../../db/schema'
import { requireAccountOperator } from '../../../../utils/require-admin'
import { recheckAdmins } from '../../../../utils/socket-channels'

const bodySchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string(),
})

export default defineHandler(async (event) => {
  const role = await requireAccountOperator(event)
  if (role !== 'operator') {
    throw new HTTPError({ status: 403, message: '管理者のパスワードは環境変数で管理されています' })
  }
  const userId = event.context.operatorAuth?.userId
  const sessionId = event.context.operatorAuth?.sessionId
  if (!userId || !sessionId) throw new HTTPError({ status: 401 })

  const auth = await event.context.auth
  if (!auth) throw new HTTPError({ status: 503 })

  const raw = await readBody(event).catch(() => null)
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) throw new HTTPError({ status: 400 })

  if (!validatePassword(parsed.data.newPassword)) {
    throw new HTTPError({ status: 400, message: '新しいパスワードは8〜128文字（空白のみ不可）で入力してください。' })
  }

  const credential = event.context.db
    .select({ id: account.id, password: account.password })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, 'credential')))
    .get()

  if (!credential?.password) throw new HTTPError({ status: 400 })

  const { password } = await auth.$context
  const matches = await password.verify({
    hash: credential.password,
    password: parsed.data.currentPassword,
  })
  if (!matches) {
    throw new HTTPError({ status: 400, message: '現在のパスワードが正しくありません。' })
  }

  const newHash = await password.hash(parsed.data.newPassword)
  const now = new Date()

  event.context.db.transaction(tx => {
    tx.update(account)
      .set({ password: newHash })
      .where(eq(account.id, credential.id))
      .run()

    // 自身の再設定URLを失効
    tx.update(passwordResetToken)
      .set({ revokedAt: now })
      .where(and(
        eq(passwordResetToken.userId, userId),
        isNull(passwordResetToken.usedAt),
        isNull(passwordResetToken.revokedAt),
        gt(passwordResetToken.expiresAt, now),
      ))
      .run()

    // 現在のセッション以外をすべて失効
    tx.delete(session)
      .where(and(eq(session.userId, userId), ne(session.id, sessionId)))
      .run()
  })

  await recheckAdmins()
  return { ok: true }
})
