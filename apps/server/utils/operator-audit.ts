import { HTTPError, type H3Event } from 'h3'
import { isAPIError } from 'better-auth/api'
import { logger } from './logger'

export const operatorOperations = {
  list: 'operator.list', invite: 'invitation.issue', revoke: 'invitation.revoke',
  delete: 'operator.delete', ban: 'operator.suspend', restore: 'operator.restore',
  sessions: 'session.revoke_all', reset: 'password_reset.issue', cancel: 'password_reset.revoke',
} as const
export const accountOperations = { others: 'session.revoke_others', name: 'account.name.update', password: 'account.password.update' } as const
type Operation = typeof operatorOperations[keyof typeof operatorOperations]
  | typeof accountOperations[keyof typeof accountOperations] | 'session.list' | 'session.revoke'
  | 'operator.create' | 'password_reset.complete'

// 既存の認証コンテキストから確定できる実行者だけを返し、共同ホストにはBetter Auth IDを付けない。
export function operatorActor(event: H3Event) {
  const role = event.context.operator
  return {
    actorRole: role,
    actorId: role === 'admin' || role === 'operator' ? event.context.identity?.id : undefined,
  }
}

// 生の入力・戻り値・例外をロガーへ渡さず、固定属性の作成と出力を隔離する。
export function writeOperatorAudit(event: H3Event, logEvent: string, operation: string | undefined,
  attributes: { targetUserId?: string; reason?: string; scope?: string; transport?: string } = {}) {
  try {
    logger.info({ event: logEvent, operation, ...operatorActor(event), ...attributes,
      ...(event.context.requestId ? { requestId: event.context.requestId } : {}),
    })
  } catch { /* ログ障害で操作結果を変えない。 */ }
}

export async function auditOperation<T>(event: H3Event, operation: Operation,
  work: (target: (id: string) => void) => Promise<T>,
  invalidReason: 'invalid_state' | 'invalid_credential' | 'conflict' = 'invalid_state') {
  let targetUserId: string | undefined
  let result: T
  try {
    result = await work(id => { targetUserId = id })
  } catch (error) {
    try {
      const status = error instanceof HTTPError ? error.status : isAPIError(error) ? error.statusCode : 500
      if (status >= 500) {
        writeOperatorAudit(event, operation.startsWith('session.revoke') ? 'session.revoke.failed' : 'admin.action.failed', operation, { targetUserId, reason: 'operation_failed' })
      } else if (!operation.startsWith('session.revoke')) {
        const reason = status === 409 ? 'conflict' : status === 404 ? 'not_found'
          : status === 410 ? 'invalid_credential' : status === 400 || status === 422 ? invalidReason : undefined
        if (reason) writeOperatorAudit(event, 'admin.action.rejected', operation, { targetUserId, reason })
      }
    } catch { /* 例外の分類に失敗しても元の例外を置き換えない。 */ }
    throw error
  }
  try {
    const scopes = { 'session.revoke': 'single', 'session.revoke_all': 'all', 'session.revoke_others': 'others' } as const
    if (Object.hasOwn(scopes, operation)) {
      writeOperatorAudit(event, 'session.revoked', operation, { targetUserId, scope: scopes[operation as keyof typeof scopes] })
    } else {
      writeOperatorAudit(event, 'admin.action.completed', operation, { targetUserId })
    }
  } catch { /* 監査の失敗を操作の失敗として扱わない。 */ }
  return result
}

export function deniedOperatorAudit(event: H3Event, origin = false, operation?: string) {
  try {
    if (event.req.method !== 'POST' ||
        !['/api/admin/operators', '/api/admin/account', '/api/admin/sessions', '/api/operator/link',
          '/api/cohost/login', '/api/venue/enter'].includes(event.url.pathname)) return
    // 早期拒否では監査のためにbodyを読まず、未確定のoperationは省略する。
    writeOperatorAudit(event, origin ? 'origin.rejected' : 'authz.access.denied', operation, {
      reason: origin ? event.req.headers.get('origin') ? 'untrusted' : 'missing' : 'insufficient_permission', transport: 'http',
    })
  } catch { /* ログ出力に失敗しても元の拒否を維持する。 */ }
}
