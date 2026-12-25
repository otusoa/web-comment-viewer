import { and, eq, ne } from 'drizzle-orm'
import { HTTPError, defineHandler } from 'h3'
import { session } from '../../../../../db/schema'
import { requireAccountOperator } from '../../../../../utils/require-admin'
import { recheckAdmins } from '../../../../../utils/socket-channels'

export default defineHandler(async (event) => {
  await requireAccountOperator(event)
  const userId = event.context.operatorAuth?.userId
  const sessionId = event.context.operatorAuth?.sessionId
  if (!userId || !sessionId) throw new HTTPError({ status: 401 })

  const result = event.context.db
    .delete(session)
    .where(and(eq(session.userId, userId), ne(session.id, sessionId)))
    .run()

  await recheckAdmins()
  return { ok: true, revokedCount: result.changes }
})
