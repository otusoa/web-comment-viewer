import { desc } from 'drizzle-orm'
import { defineHandler } from 'h3'
import type { OperatorInvitationSummary } from 'shared'
import { operatorInvitation } from '../../../db/schema'
import { getTokenStatus } from '../../../utils/operator-tokens'
import { requireAdmin } from '../../../utils/require-admin'

export default defineHandler(async (event) => {
  await requireAdmin(event)
  const now = new Date()
  const rows = event.context.db
    .select()
    .from(operatorInvitation)
    .orderBy(desc(operatorInvitation.createdAt))
    .all()

  const items: OperatorInvitationSummary[] = rows.map(row => ({
    id: row.id,
    status: getTokenStatus(row, now),
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    usedAt: row.usedAt ? row.usedAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
  }))
  return { invitations: items }
})
