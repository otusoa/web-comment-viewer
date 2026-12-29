const messages = {
  'nitro.start': 'Nitro を起動しました',
  'nitro.close': 'Nitro を終了します',
  'admin.sync.failed': '管理者の同期に失敗したため認証を停止しました',
  'admin.username.conflict': '管理者のユーザー名が運営者と重複しています',
  'admin.created': '管理者を作成しました',
  'admin.password.updated': '管理者情報を更新しました',
  'admin.profile.updated': '管理者情報を更新しました',
  'venue.created': '発表場を初期化しました',
  'venue.restored': '発表場の設定を復元しました',
  'venue.updated': '発表場の設定を更新しました',
  'venue.cleanup.failed': '入場記録とPIN試行記録の削除に失敗しました',
  'cohost.changed': '共同ホストの認証設定を更新しました',
  'cohost.login': '共同ホストがログインしました',
  'cohost.logout': '共同ホストがログアウトしました',
  'cohost.expired': '共同ホストの接続期限が切れました',
  'ws.closed': '接続を解除しました',
  'ws.notice_failed': '退出通知を送信できませんでした',
  'ws.accepted': '接続を受け付けました',
  'ws.terminate_failed': '接続の強制切断に失敗しました',
  'ws.force_closed': '応答しない接続を強制切断しました',
  'player.kicked': '登壇者を強制退室させました',
  'comments.acceptance_updated': 'コメント受付の変更を要求しました',
  'comments.cleared': '弾幕を消去しました',
  'otlp.shutdown.timeout': 'ログ転送の終了期限に達しました',
  'otlp.shutdown.failed': 'ログ転送の終了に失敗しました',
  'otlp.shutdown.complete': 'ログ転送の終了処理が完了しました',
  'ws.connection.rejected': '接続を拒否しました',
  'ws.authorization.revoked': '接続の権限が失効しました',
  'auth.login.succeeded': 'ログインしました',
  'auth.logout.succeeded': 'ログアウトしました',
  'auth.login.rejected': 'ログインを拒否しました',
  'auth.backend.failed': '認証基盤の処理に失敗しました',
  'authz.access.denied': '操作の権限がありません',
  'session.revoked': 'セッションを失効しました',
  'session.revoke.failed': 'セッションの失効に失敗しました',
  'admin.action.completed': '管理操作が完了しました',
  'admin.action.rejected': '管理操作を拒否しました',
  'admin.action.failed': '管理操作に失敗しました',
  'rate_limit.blocked': 'レート制限を適用しました',
  'origin.rejected': 'Originを拒否しました',
  'turnstile.verification.rejected': '検証が成立しませんでした',
  'turnstile.unavailable': '検証サービスを利用できません',
} as const

type Validator = (value: unknown) => boolean
type Fields = Record<string, Validator>
const oneOf = (...values: readonly (string | number | boolean)[]): Validator => value => values.some(item => item === value)
const boolean: Validator = value => typeof value === 'boolean'
const integer: Validator = value => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const uuid: Validator = value => typeof value === 'string' && value.length === 36 && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
const actor = { actorId: (value: unknown) => value === 'admin' || uuid(value), actorRole: oneOf('admin', 'operator') }
const sharedActor = { ...actor, actorRole: oneOf('admin', 'operator', 'cohost') }
const request = { requestId: uuid }
const channel = oneOf('public', 'participant', 'presenter', 'admin', 'operator', 'cohost')
const privilegedChannel = oneOf('admin', 'operator', 'cohost', 'presenter')
const sessionOperations = ['session.revoke', 'session.revoke_all', 'session.revoke_others'] as const
const adminOperations = [
  'operator.create', 'operator.suspend', 'operator.restore', 'operator.delete',
  'invitation.issue', 'invitation.revoke', 'password_reset.issue', 'password_reset.revoke',
  'password_reset.complete', 'venue.pin.view', 'cohost.pin.view', 'session.list', 'operator.list',
  'account.password.update', 'account.name.update',
] as const
const targetOperations = oneOf('operator.suspend', 'operator.restore', 'operator.delete', 'password_reset.issue', 'password_reset.revoke', 'session.list')
const authzOperations = [...adminOperations, ...sessionOperations, 'venue.update', 'venue.pin.regenerate', 'cohost.update', 'comments.clear', 'comments.acceptance.update']
const turnstileOperations = ['login', 'cohost.login', 'venue.enter', 'operator.create', 'password_reset.complete']
const allOperations = [...authzOperations, ...turnstileOperations, 'logout', 'cohost.logout', 'comments.post', 'connection.join']
const adminFields = { ...sharedActor, ...request, targetUserId: uuid, operation: oneOf(...adminOperations) }
const sessionFields = { ...actor, ...request, targetUserId: uuid, operation: oneOf(...sessionOperations) }

// Severityは呼び出し元と集約の双方で照合し、未知の組を集約領域へ登録しない。
export const rejectionLevels = Object.freeze({
  'auth.login.rejected': 20,
  'authz.access.denied': 40,
  'rate_limit.blocked': 40,
  'origin.rejected': 40,
  'ws.connection.rejected': 40,
  'turnstile.verification.rejected': 20,
} as const)

const policies: Record<keyof typeof messages, readonly [number, Fields]> = {
  'nitro.start': [30, {}], 'nitro.close': [30, {}],
  'admin.sync.failed': [50, {}], 'admin.username.conflict': [50, {}],
  'admin.created': [30, {}], 'admin.password.updated': [30, {}], 'admin.profile.updated': [30, {}],
  'venue.created': [30, { isOpen: boolean, pinEnabled: boolean }],
  'venue.restored': [30, { isOpen: boolean, pinEnabled: boolean }],
  'venue.updated': [30, { ...sharedActor, ...request, isOpen: boolean, pinEnabled: boolean, regenerate: boolean, revoke: boolean, commentsPaused: boolean }],
  'venue.cleanup.failed': [50, {}],
  'cohost.changed': [30, { ...sharedActor, ...request, hours: integer }],
  'cohost.login': [30, { actorRole: oneOf('cohost'), ...request }],
  'cohost.logout': [30, { actorRole: oneOf('cohost'), ...request }],
  'cohost.expired': [40, { channel: oneOf('cohost'), reason: oneOf('cohost_expired'), transport: oneOf('websocket') }],
  'comments.acceptance_updated': [30, { ...sharedActor, ...request, commentsPaused: boolean, changed: boolean }],
  'comments.cleared': [30, { ...sharedActor, ...request }],
  'player.kicked': [30, { ...sharedActor, ...request, reconnecting: boolean }],
  'ws.accepted': [30, { channel: privilegedChannel, ...request }],
  'ws.closed': [20, { channel: privilegedChannel }],
  'ws.notice_failed': [40, { channel: oneOf('participant', 'presenter') }],
  'ws.terminate_failed': [40, {}], 'ws.force_closed': [40, {}],
  'ws.connection.rejected': [40, { channel, operation: oneOf('connection.join'), reason: oneOf('unauthenticated', 'unauthorized', 'invalid_credential', 'slot_unavailable', 'join_timeout', 'invalid_message'), transport: oneOf('websocket'), ...request }],
  'ws.authorization.revoked': [40, { channel, reason: oneOf('session_revoked', 'venue_permission_revoked', 'authorization_changed'), transport: oneOf('websocket') }],
  'auth.login.succeeded': [30, { ...actor, operation: oneOf('login') }],
  'auth.logout.succeeded': [30, { ...actor, ...request, operation: oneOf('logout') }],
  'auth.login.rejected': [20, { operation: oneOf('login', 'cohost.login'), reason: oneOf('invalid_credential'), transport: oneOf('http'), ...request }],
  'auth.backend.failed': [50, { reason: oneOf('session_read_failed', 'session_delete_failed', 'authentication_failed') }],
  'authz.access.denied': [40, { ...sharedActor, ...request, operation: oneOf(...authzOperations), reason: oneOf('insufficient_permission'), transport: oneOf('http') }],
  'session.revoked': [30, { ...sessionFields, scope: oneOf('single', 'all', 'others') }],
  'session.revoke.failed': [50, { ...sessionFields, reason: oneOf('operation_failed') }],
  'admin.action.completed': [30, adminFields],
  'admin.action.rejected': [20, { ...adminFields, reason: oneOf('conflict', 'invalid_state', 'not_found', 'invalid_credential') }],
  'admin.action.failed': [50, { ...adminFields, reason: oneOf('operation_failed') }],
  'rate_limit.blocked': [40, { operation: oneOf(...turnstileOperations, 'comments.post'), transport: oneOf('http'), ...request }],
  'origin.rejected': [40, { operation: oneOf(...allOperations), reason: oneOf('missing', 'untrusted'), transport: oneOf('http', 'websocket'), ...request }],
  'turnstile.verification.rejected': [20, { operation: oneOf(...turnstileOperations), reason: oneOf('verification_rejected'), transport: oneOf('http'), ...request }],
  'turnstile.unavailable': [50, { operation: oneOf(...turnstileOperations), reason: oneOf('service_unavailable'), ...request }],
  'otlp.shutdown.failed': [40, {}], 'otlp.shutdown.timeout': [40, {}],
  'otlp.shutdown.complete': [20, { durationMs: value => typeof value === 'number' && Number.isFinite(value) && value >= 0 }],
}

export function logLevel(event: string): number | undefined {
  return Object.hasOwn(policies, event) ? policies[event as keyof typeof policies][0] : undefined
}

function ownValue(input: unknown, key: string): unknown {
  if (input === null || typeof input !== 'object') return undefined
  return Object.getOwnPropertyDescriptor(input, key)?.value
}

// Pino の整形と計装の前に、登録済みのイベントと定型文だけに投影する。
export function projectLog(input: unknown): Record<string, string | number | boolean> {
  try {
    return project(input)
  } catch {
    // Proxy等の属性参照が失敗しても入力や例外を出力しない。
    return { event: 'log.unclassified', msg: '未登録のログイベント' }
  }
}

function project(input: unknown): Record<string, string | number | boolean> {
  const event = ownValue(input, 'event')
  if (typeof event !== 'string' || !Object.hasOwn(messages, event)) {
    return { event: 'log.unclassified', msg: '未登録のログイベント' }
  }
  const output: Record<string, string | number | boolean> = { event }
  const aggregated = Object.hasOwn(rejectionLevels, event) && ownValue(input, 'aggregated') === true
  const overflow = aggregated && ownValue(input, 'overflow') === true
  const fields = policies[event as keyof typeof policies][1]
  for (const [key, validate] of Object.entries(fields)) {
    if (aggregated && (overflow || !['operation', 'reason', 'transport'].includes(key))) continue
    const value = ownValue(input, key)
    if (validate(value)) output[key] = value as string | number | boolean
  }
  if (output.actorRole === 'cohost') delete output.actorId
  if (event.startsWith('admin.action.') && !targetOperations(output.operation)) delete output.targetUserId
  if (output.targetUserId === output.actorId) delete output.targetUserId
  if (event === 'session.revoked') {
    const scopes: Record<string, string> = { 'session.revoke': 'single', 'session.revoke_all': 'all', 'session.revoke_others': 'others' }
    if (output.scope !== scopes[String(output.operation)]) delete output.scope
  }
  if (aggregated) {
    const count = ownValue(input, 'count')
    if (integer(count) && (count as number) > 0 && ownValue(input, 'windowSeconds') === 60) {
      output.aggregated = true
      output.count = count as number
      output.windowSeconds = 60
      if (overflow) output.overflow = true
    }
  }
  output.msg = messages[event as keyof typeof messages]
  return output
}
