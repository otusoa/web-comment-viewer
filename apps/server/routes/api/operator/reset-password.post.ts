import { and, eq, gt, isNull } from 'drizzle-orm'
import { HTTPError, defineHandler, readBody } from 'h3'
import { validatePassword } from 'shared'
import { z } from 'zod'
import { account, passwordResetToken, session, user } from '../../../db/schema'
import { getClientIp } from '../../../utils/comment-rate-limit'
import { checkTokenRateLimit, hashOpaqueToken } from '../../../utils/operator-tokens'
import { getOperatorSession } from '../../../utils/require-admin'
import { recheckAdmins } from '../../../utils/socket-channels'
import { verifyTurnstile } from '../../../utils/turnstile'

const bodySchema = z.object({
  token: z.string().min(1).max(200),
  password: z.string(),
})

export default defineHandler(async (event) => {
  if (await getOperatorSession(event)) {
    throw new HTTPError({ status: 409, message: 'すでに管理画面にログインしています。ログアウトしてから操作してください。' })
  }
  const auth = await event.context.auth
  if (!auth) throw new HTTPError({ status: 503 })

  const raw = await readBody(event).catch(() => null)
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) throw new HTTPError({ status: 400 })

  const tokenHash = hashOpaqueToken(parsed.data.token)
  const ip = getClientIp(event)
  if (!checkTokenRateLimit('execute', ip, tokenHash)) {
    throw new HTTPError({ status: 429, message: '試行回数が上限に達しました。しばらく待ってからやり直してください。' })
  }

  await verifyTurnstile(event, 'admin_login')

  if (!validatePassword(parsed.data.password)) {
    throw new HTTPError({ status: 400, message: 'パスワードは8〜128文字（空白のみ不可）で入力してください。' })
  }

  const { password } = await auth.$context
  const passwordHash = await password.hash(parsed.data.password)
  const now = new Date()

  let outcome: 'ok' | 'invalid_token'
  try {
    outcome = event.context.db.transaction(tx => {
      const tokenRow = tx.select({
        id: passwordResetToken.id,
        userId: passwordResetToken.userId,
      })
        .from(passwordResetToken)
        .where(and(
          eq(passwordResetToken.tokenHash, tokenHash),
          isNull(passwordResetToken.usedAt),
          isNull(passwordResetToken.revokedAt),
          gt(passwordResetToken.expiresAt, now),
        ))
        .get()

      if (!tokenRow) return 'invalid_token' as const

      const updated = tx.update(passwordResetToken)
        .set({ usedAt: now })
        .where(and(
          eq(passwordResetToken.id, tokenRow.id),
          isNull(passwordResetToken.usedAt),
          isNull(passwordResetToken.revokedAt),
          gt(passwordResetToken.expiresAt, now),
        ))
        .run()

      if (updated.changes !== 1) return 'invalid_token' as const

      const target = tx.select({
        id: user.id,
        role: user.role,
        banned: user.banned,
      }).from(user).where(eq(user.id, tokenRow.userId)).get()

      if (!target || target.role !== 'operator' || target.banned) {
        throw new Error('INVALID_TARGET')
      }

      tx.update(account)
        .set({ password: passwordHash })
        .where(and(eq(account.userId, target.id), eq(account.providerId, 'credential')))
        .run()

      tx.delete(session).where(eq(session.userId, target.id)).run()
      return 'ok' as const
    })
  } catch (err: unknown) {
    if (err instanceof Error && err.message === 'INVALID_TARGET') {
      outcome = 'invalid_token'
    } else {
      throw err
    }
  }

  if (outcome === 'invalid_token') {
    throw new HTTPError({ status: 404, message: '再設定URLが無効か、有効期限が切れています。' })
  }

  await recheckAdmins()
  return { ok: true }
})
