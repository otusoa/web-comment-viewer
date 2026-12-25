import { desc, eq } from 'drizzle-orm'
import { defineHandler } from 'h3'
import type { PasswordResetSummary } from 'shared'
import { passwordResetToken, user } from '../../../db/schema'
import { getTokenStatus } from '../../../utils/operator-tokens'
import { requireAdmin } from '../../../utils/require-admin'

export default defineHandler(async (event) => {
  await requireAdmin(event)
  const now = new Date()
  const rows = event.context.db
    .select({
      id: passwordResetToken.id,
      userId: passwordResetToken.userId,
      username: user.displayUsername,
      fallbackUsername: user.username,
      displayName: user.name,
      expiresAt: passwordResetToken.expiresAt,
      usedAt: passwordResetToken.usedAt,
      revokedAt: passwordResetToken.revokedAt,
      createdAt: passwordResetToken.createdAt,
    })
    .from(passwordResetToken)
    .innerJoin(user, eq(passwordResetToken.userId, user.id))
    .orderBy(desc(passwordResetToken.createdAt))
    .all()

  const items: PasswordResetSummary[] = rows.map(row => ({
    id: row.id,
    userId: row.userId,
    username: row.username ?? row.fallbackUsername ?? '',
    displayName: row.displayName,
    status: getTokenStatus(row, now),
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    usedAt: row.usedAt ? row.usedAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
  }))
  return { resets: items }
})
