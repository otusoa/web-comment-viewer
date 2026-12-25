import { randomUUID } from 'node:crypto'
import { and, gt, isNull, sql } from 'drizzle-orm'
import { HTTPError, defineHandler, readBody } from 'h3'
import { z } from 'zod'
import { operatorInvitation } from '../../../db/schema'
import { generateOpaqueToken } from '../../../utils/operator-tokens'
import { requireAdmin } from '../../../utils/require-admin'

const MAX_ACTIVE_INVITATIONS = 10
const bodySchema = z.object({
  expiresInHours: z.union([
    z.literal(1),
    z.literal(6),
    z.literal(24),
    z.literal(72),
    z.literal(168),
  ]).default(24),
}).optional()

export default defineHandler(async (event) => {
  await requireAdmin(event)
  const raw = await readBody(event).catch(() => undefined)
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) throw new HTTPError({ status: 400 })
  const hours = parsed.data?.expiresInHours ?? 24

  const { token, tokenHash } = generateOpaqueToken()
  const id = randomUUID()
  const now = new Date()
  const expiresAt = new Date(now.getTime() + hours * 60 * 60 * 1000)

  const created = event.context.db.transaction(tx => {
    const active = tx.select({ count: sql<number>`count(*)` })
      .from(operatorInvitation)
      .where(and(
        isNull(operatorInvitation.usedAt),
        isNull(operatorInvitation.revokedAt),
        gt(operatorInvitation.expiresAt, now),
      ))
      .get()
    if ((active?.count ?? 0) >= MAX_ACTIVE_INVITATIONS) {
      return false
    }
    tx.insert(operatorInvitation).values({
      id,
      tokenHash,
      expiresAt,
      createdAt: now,
    }).run()
    return true
  })

  if (!created) {
    throw new HTTPError({ status: 409, message: '有効な招待URLが上限（10件）に達しています' })
  }

  return {
    id,
    token,
    expiresAt: expiresAt.toISOString(),
  }
})
