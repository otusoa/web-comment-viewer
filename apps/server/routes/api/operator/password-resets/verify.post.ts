import { and, eq, gt, isNull } from 'drizzle-orm'
import { HTTPError, defineHandler, readBody } from 'h3'
import { z } from 'zod'
import { passwordResetToken, user } from '../../../../db/schema'
import { getClientIp } from '../../../../utils/comment-rate-limit'
import { checkTokenRateLimit, hashOpaqueToken } from '../../../../utils/operator-tokens'
import { getOperatorSession } from '../../../../utils/require-admin'

const bodySchema = z.object({
  token: z.string().min(1).max(200),
})

export default defineHandler(async (event) => {
  if (await getOperatorSession(event)) {
    throw new HTTPError({ status: 409, message: 'すでに管理画面にログインしています。ログアウトしてから操作してください。' })
  }
  const raw = await readBody(event).catch(() => null)
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) throw new HTTPError({ status: 400 })

  const tokenHash = hashOpaqueToken(parsed.data.token)
  const ip = getClientIp(event)
  if (!checkTokenRateLimit('verify', ip, tokenHash)) {
    throw new HTTPError({ status: 429, message: '試行回数が上限に達しました。しばらく待ってからやり直してください。' })
  }

  const now = new Date()
  const row = event.context.db
    .select({
      expiresAt: passwordResetToken.expiresAt,
      role: user.role,
      banned: user.banned,
    })
    .from(passwordResetToken)
    .innerJoin(user, eq(passwordResetToken.userId, user.id))
    .where(and(
      eq(passwordResetToken.tokenHash, tokenHash),
      isNull(passwordResetToken.usedAt),
      isNull(passwordResetToken.revokedAt),
      gt(passwordResetToken.expiresAt, now),
    ))
    .get()

  if (!row || row.role !== 'operator' || row.banned) {
    throw new HTTPError({ status: 404, message: '再設定URLが無効か、有効期限が切れています。' })
  }

  return { valid: true, expiresAt: row.expiresAt.toISOString() }
})
