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
} as const

const booleans = ['isOpen', 'pinEnabled', 'regenerate', 'revoke', 'commentsPaused', 'changed', 'reconnecting'] as const
const channels = new Set(['public', 'participant', 'presenter', 'admin', 'operator', 'cohost'])
const roles = new Set(['admin', 'operator', 'cohost'])

function ownValue(input: unknown, key: string): unknown {
  if (input === null || typeof input !== 'object') return undefined
  return Object.getOwnPropertyDescriptor(input, key)?.value
}

// Pino の整形と計装の前に、登録済みのイベントと定型文だけに投影する。
export function projectLog(input: unknown) {
  const event = ownValue(input, 'event')
  if (typeof event !== 'string' || !Object.hasOwn(messages, event)) {
    return { event: 'log.unclassified', msg: '未登録のログイベント' }
  }
  const output: Record<string, string | number | boolean> = { event }
  const channel = ownValue(input, 'channel')
  if (typeof channel === 'string' && channels.has(channel)) output.channel = channel
  const role = ownValue(input, 'role')
  if (typeof role === 'string' && roles.has(role)) output.role = role
  for (const key of booleans) {
    const value = ownValue(input, key)
    if (typeof value === 'boolean') output[key] = value
  }
  const hours = ownValue(input, 'hours')
  if (event === 'cohost.changed' && typeof hours === 'number' && Number.isSafeInteger(hours) && hours >= 0) {
    output.hours = hours
  }
  const duration = ownValue(input, 'durationMs')
  if (event === 'otlp.shutdown.complete' && typeof duration === 'number' && Number.isFinite(duration) && duration >= 0) {
    output.durationMs = duration
  }
  output.msg = messages[event as keyof typeof messages]
  return output
}
