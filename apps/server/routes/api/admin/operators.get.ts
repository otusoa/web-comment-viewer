import { and, desc, eq, gt, isNull, like, or, sql } from 'drizzle-orm'
import { defineHandler, getQuery } from 'h3'
import type { OperatorAccountSummary } from 'shared'
import { passwordResetToken, user } from '../../../db/schema'
import { requireAdmin } from '../../../utils/require-admin'

const PAGE_SIZE = 20

export default defineHandler(async (event) => {
  await requireAdmin(event)
  const query = getQuery(event)
  const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1)
  const search = typeof query.q === 'string' ? query.q.trim() : ''
  const status = query.status === 'active' || query.status === 'banned' ? query.status : 'all'

  const conditions = [eq(user.role, 'operator')]
  if (status === 'active') conditions.push(eq(user.banned, false))
  if (status === 'banned') conditions.push(eq(user.banned, true))
  if (search) {
    const pattern = `%${search}%`
    const searchCond = or(
      like(user.username, pattern),
      like(user.displayUsername, pattern),
      like(user.name, pattern),
    )
    if (searchCond) conditions.push(searchCond)
  }

  const whereClause = and(...conditions)
  const db = event.context.db
  const totalRow = db.select({ count: sql<number>`count(*)` })
    .from(user)
    .where(whereClause)
    .get()
  const total = totalRow?.count ?? 0

  const rows = db.select({
    id: user.id,
    username: user.username,
    displayUsername: user.displayUsername,
    name: user.name,
    banned: user.banned,
    createdAt: user.createdAt,
  })
    .from(user)
    .where(whereClause)
    .orderBy(desc(user.createdAt))
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE)
    .all()

  const now = new Date()
  const activeResets = db.select({ userId: passwordResetToken.userId })
    .from(passwordResetToken)
    .where(and(
      isNull(passwordResetToken.usedAt),
      isNull(passwordResetToken.revokedAt),
      gt(passwordResetToken.expiresAt, now),
    ))
    .all()
  const resetUserIds = new Set(activeResets.map(r => r.userId))

  const operators: OperatorAccountSummary[] = rows.map(row => ({
    id: row.id,
    username: row.displayUsername ?? row.username ?? '',
    displayName: row.name,
    banned: Boolean(row.banned),
    createdAt: row.createdAt.toISOString(),
    hasActiveReset: resetUserIds.has(row.id),
  }))

  return {
    operators,
    total,
    page,
    pageSize: PAGE_SIZE,
  }
})
