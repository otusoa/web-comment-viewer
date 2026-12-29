import { eq } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { createAuthMiddleware, isAPIError } from 'better-auth/api'
import { session } from '../db/schema'
import { getOperatorSession } from './require-admin'
import { logger } from './logger'

const credentialMessages = new Set(['Username or password not found', 'User not found', 'Password not found', 'Invalid password'])

export const authAuditLogger = {
  level: 'warn' as const,
  log(_level: string, message: string) {
    try {
      if (credentialMessages.has(message)) {
        logger.debug({ event: 'auth.login.rejected', operation: 'login', reason: 'invalid_credential' })
      } else if (message === 'Failed to read session from database' || message === 'Failed to delete session from database') {
        logger.error({ event: 'auth.backend.failed', reason: message === 'Failed to read session from database' ? 'session_read_failed' : 'session_delete_failed' })
      }
      // 未照合の文言・追加引数・例外は転送しない。
    } catch { /* Better Auth内部Loggerの障害を認証から分離する。 */ }
  },
}

export const authAuditAfter = createAuthMiddleware(async ctx => {
  try {
    if (ctx.path !== '/sign-in/username') return
    const returned = ctx.context.returned
    const user = ctx.context.newSession?.user
    const returnedUser = returned && typeof returned === 'object' && 'user' in returned ? returned.user : undefined
    if (!returned || typeof returned !== 'object' || isAPIError(returned) || !user ||
        !returnedUser || typeof returnedUser !== 'object' || !('id' in returnedUser) || returnedUser.id !== user.id ||
        !('token' in returned) || typeof returned.token !== 'string' ||
        (user.role !== 'admin' && user.role !== 'operator')) return
    logger.info({ event: 'auth.login.succeeded', operation: 'login', actorId: user.id, actorRole: user.role })
  } catch { /* Hookのログ失敗で認証結果を変更しない。 */ }
})

type LogoutActor = { sessionId: string; actorId: string; actorRole: 'admin' | 'operator' }

export async function captureLogoutActor(event: H3Event): Promise<LogoutActor | undefined> {
  try {
    // ログアウト前の監査用確認ではセッションを更新しない。
    const role = await getOperatorSession(event, undefined, { disableRefresh: true })
    const { sourceId, identity } = event.context
    if ((role === 'admin' || role === 'operator') && sourceId && identity) {
      return { sessionId: sourceId, actorId: identity.id, actorRole: role }
    }
  } catch { /* 監査用の事前確認が失敗しても既存のログアウトは実行する。 */ }
}

export function recordLogout(event: H3Event, actor: LogoutActor | undefined, response: Response) {
  if (!actor || !response.ok) return
  try {
    if (event.context.db.select({ id: session.id }).from(session).where(eq(session.id, actor.sessionId)).get()) return
    logger.info({ event: 'auth.logout.succeeded', operation: 'logout', actorId: actor.actorId, actorRole: actor.actorRole,
      ...(event.context.requestId ? { requestId: event.context.requestId } : {}),
    })
  } catch { /* DB不在を確認できなければ成功ログを出さない。 */ }
}
