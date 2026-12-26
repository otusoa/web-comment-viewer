import { and, eq, ne } from 'drizzle-orm'
import { defineHandler, HTTPError, readValidatedBody } from 'h3'
import { z } from 'zod'
import { nameRule, passwordRule } from '../../../db/admin'
import { changePassword } from '../../../db/operator-links'
import { account, session, user } from '../../../db/schema'
import { requireAccount } from '../../../utils/require-admin'
import { disconnectSessions } from '../../../utils/socket-channels'

const command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('others') }),
  z.object({ action: z.literal('name'), name: nameRule }),
  z.object({ action: z.literal('password'), current: passwordRule, password: passwordRule, confirm: z.string() })
    .refine(v => v.password === v.confirm),
])

export default defineHandler(async event => {
  const input = await readValidatedBody(event, command)
  const { id } = await requireAccount(event)
  const { db, sourceId, operator } = event.context
  if (input.action === 'others') {
    db.delete(session).where(and(eq(session.userId, id), ne(session.id, sourceId!))).run()
  } else {
    if (operator !== 'operator') throw new HTTPError({ status: 403 })
    if (input.action === 'name') {
      db.update(user).set({ name: input.name }).where(eq(user.id, id)).run()
      return { ok: true }
    }
    const { password } = await (await event.context.auth)!.$context
    const credential = () => db.select().from(account).where(and(eq(account.userId, id), eq(account.providerId, 'credential'))).get()
    const hash = credential()?.password
    if (!hash || !await password.verify({ hash, password: input.current })) throw new HTTPError({ status: 422 })
    const next = await password.hash(input.password)
    await requireAccount(event)
    if (credential()?.password !== hash || sourceId !== event.context.sourceId) throw new HTTPError({ status: 409 })
    db.transaction(tx => changePassword(tx, id, next, sourceId))
  }
  disconnectSessions(id, { type: 'others', keep: sourceId! })
  return { ok: true }
})
