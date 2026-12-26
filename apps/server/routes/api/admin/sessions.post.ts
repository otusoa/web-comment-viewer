import Bowser from 'bowser'
import { and, eq } from 'drizzle-orm'
import { defineHandler, HTTPError, readValidatedBody } from 'h3'
import { z } from 'zod'
import { session } from '../../../db/schema'
import { operator } from '../../../db/operator-links'
import { requireAccount, requireAdmin } from '../../../utils/require-admin'
import { disconnectSessions } from '../../../utils/socket-channels'

const command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list'), userId: z.uuid().optional() }),
  z.object({ action: z.literal('revoke'), userId: z.uuid().optional(), id: z.string().min(1).max(128) }),
])

export default defineHandler(async event => {
  const input = await readValidatedBody(event, command)
  const identity = await requireAccount(event)
  const { db, sourceId } = event.context
  if (input.userId) {
    await requireAdmin(event)
    operator(db, input.userId)
  }
  const userId = input.userId ?? identity.id
  if (input.action === 'revoke') {
    if (input.id === sourceId) throw new HTTPError({ status: 403 })
    const result = db.delete(session).where(and(eq(session.userId, userId), eq(session.id, input.id))).run()
    if (!result.changes) throw new HTTPError({ status: 404 })
    disconnectSessions(userId, { type: 'single', id: input.id })
    return { ok: true }
  }
  const auth = (await event.context.auth)!
  const headers = event.req.headers
  const rows = input.userId
    ? (await auth.api.listUserSessions({ headers, body: { userId } })).sessions
    : await auth.api.listSessions({ headers })
  return rows.filter(row => row.expiresAt.getTime() > Date.now()).map(row => {
    const ua = row.userAgent ? Bowser.parse(row.userAgent) : undefined
    return {
      id: row.id, current: row.id === sourceId, createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(), expiresAt: row.expiresAt.toISOString(),
      os: ua?.os.name, browser: ua?.browser.name, device: ua?.platform.type, ip: row.ipAddress,
    }
  }).sort((a, b) => Number(b.current) - Number(a.current) || b.createdAt.localeCompare(a.createdAt))
})
