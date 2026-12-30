import { and, desc, eq, or, sql } from 'drizzle-orm'
import { defineHandler, HTTPError, readValidatedBody, type H3Event } from 'h3'
import { z } from 'zod'
import { operatorInvitation as invite, passwordResetToken as reset, user, session } from '../../../db/schema'
import { active, issueLink, operator, revokeReset } from '../../../db/operator-links'
import { requireAdmin } from '../../../utils/require-admin'
import { disconnectSessions } from '../../../utils/socket-channels'
import { auditOperation, operatorOperations } from '../../../utils/operator-audit'

const command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list'), page: z.int().min(0).default(0), query: z.string().max(50).default(''),
    state: z.enum(['all', 'active', 'banned']).default('all') }),
  z.object({ action: z.literal('invite'), hours: z.literal([1, 6, 24, 72, 168]).default(24) }),
  z.object({ action: z.literal('revoke'), id: z.uuid().optional() }),
  z.object({ action: z.literal('delete'), id: z.uuid(), username: z.string() }),
  z.object({ action: z.enum(['ban', 'restore', 'sessions', 'reset', 'cancel']), id: z.uuid() }),
])

export default defineHandler(async event => {
  const input = await readValidatedBody(event, command)
  await requireAdmin(event, operatorOperations[input.action])
  return auditOperation(event, operatorOperations[input.action], targetUser => execute(event, input, targetUser))
})

async function execute(event: H3Event, input: z.infer<typeof command>, targetUser: (id: string) => void) {
  const { db } = event.context
  if (input.action === 'list') {
    const { id, name, displayUsername: username, banned, createdAt } = user
    const users = db.select({ id, name, username, banned, createdAt }).from(user)
      .where(and(eq(user.role, 'operator'), input.state === 'all' ? undefined : eq(banned, input.state === 'banned'),
        or(sql`instr(lower(${name}), lower(${input.query}))`, sql`instr(${user.username}, lower(${input.query}))`,
          eq(id, input.query.trim().toLowerCase()))))
      .orderBy(desc(createdAt), id).limit(21).offset(input.page * 20).all()
    const fields = (t: typeof invite | typeof reset) => ({
      id: t.id, createdAt: t.createdAt, expiresAt: t.expiresAt, usedAt: t.usedAt, revokedAt: t.revokedAt,
    })
    const invitations = db.select(fields(invite)).from(invite).orderBy(desc(invite.createdAt)).all()
    const resets = db.select({ ...fields(reset), userId: reset.userId, username }).from(reset)
      .innerJoin(user, eq(reset.userId, user.id)).orderBy(desc(reset.createdAt)).all()
    return { users: users.slice(0, 20), more: users.length > 20, invitations, resets }
  }
  if (input.action === 'invite') return issueLink(db, input.hours)
  if (input.action === 'revoke') {
    db.update(invite).set({ revokedAt: new Date() }).where(and(active(invite), input.id ? eq(invite.id, input.id) : undefined)).run()
    return { ok: true }
  }
  const { id, action } = input
  const target = operator(db, id)
  targetUser(id)
  if (action === 'reset') return issueLink(db, 1, id)
  if (action === 'cancel') {
    revokeReset(db, id)
    return { ok: true }
  }
  const auth = (await event.context.auth)!
  const options = { headers: event.req.headers, body: { userId: id } }
  if (action === 'restore') {
    await auth.api.unbanUser(options)
    return { ok: true }
  }
  if (action === 'delete') {
    if (input.username !== target.displayUsername) throw new HTTPError({ status: 400 })
    await auth.api.removeUser(options)
  } else if (action === 'sessions') {
    await auth.api.revokeUserSessions(options)
  } else {
    // 停止と再設定URL・セッションの失効を一括で確定する。
    db.transaction(tx => {
      tx.update(user).set({ banned: true }).where(eq(user.id, id)).run()
      revokeReset(tx, id)
      tx.delete(session).where(eq(session.userId, id)).run()
    })
  }
  disconnectSessions(id, { type: 'all' })
  return { ok: true }
}
