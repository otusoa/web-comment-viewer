import { randomUUID } from 'node:crypto'
import { and, eq, gt, isNull } from 'drizzle-orm'
import { HTTPError, defineHandler, getRouterParam } from 'h3'
import { passwordResetToken, user } from '../../../../../db/schema'
import { generateOpaqueToken } from '../../../../../utils/operator-tokens'
import { requireAdmin } from '../../../../../utils/require-admin'

const RESET_DURATION_MS = 60 * 60 * 1000 // 固定1時間

export default defineHandler(async (event) => {
  await requireAdmin(event)
  const targetId = getRouterParam(event, 'id')
  if (!targetId) throw new HTTPError({ status: 400 })

  const { token, tokenHash } = generateOpaqueToken()
  const id = randomUUID()
  const now = new Date()
  const expiresAt = new Date(now.getTime() + RESET_DURATION_MS)

  const result = event.context.db.transaction(tx => {
    const target = tx.select({
      id: user.id,
      role: user.role,
      banned: user.banned,
    }).from(user).where(eq(user.id, targetId)).get()

    if (!target || target.role !== 'operator') {
      return { status: 'not_found' as const }
    }
    if (target.banned) {
      return { status: 'banned' as const }
    }

    // 既存の有効な再設定URLを即時失効させる
    tx.update(passwordResetToken)
      .set({ revokedAt: now })
      .where(and(
        eq(passwordResetToken.userId, targetId),
        isNull(passwordResetToken.usedAt),
        isNull(passwordResetToken.revokedAt),
        gt(passwordResetToken.expiresAt, now),
      ))
      .run()

    tx.insert(passwordResetToken).values({
      id,
      userId: targetId,
      tokenHash,
      expiresAt,
      createdAt: now,
    }).run()

    return { status: 'ok' as const }
  })

  if (result.status === 'not_found') throw new HTTPError({ status: 404 })
  if (result.status === 'banned') {
    throw new HTTPError({ status: 409, message: '停止中の運営者には再設定URLを発行できません' })
  }

  return {
    id,
    token,
    expiresAt: expiresAt.toISOString(),
  }
})
