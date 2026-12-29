import { definePlugin } from 'nitro'
import { turnstileConfig } from '../utils/turnstile'
import { openDatabase } from '../db'
import { cleanupIntervalMs, cleanupVenueRecords } from '../db/cleanup'
import { createAuth } from '../db/auth'
import { createVenueService } from '../db/venue'
import { readAdminConfig, syncAdmin } from '../db/admin'
import { logger } from '../utils/logger'
import { broadcastAdminStats, closeSockets } from '../utils/socket-channels'
import { onStatsChange } from '../utils/stats-events'
import { initializeRequestId } from '../utils/request-id'

export default definePlugin((nitro) => {
  turnstileConfig()
  const config = readAdminConfig()
  const db = openDatabase()
  cleanupVenueRecords(db)
  const venue = createVenueService(db)
  const auth = createAuth(db)
  const trustedOrigins = new Set(auth.options.trustedOrigins)
  const unsubscribe = onStatsChange(() => broadcastAdminStats(venue.statsSettings))
  // 管理者の同期中は認証処理と終了処理で完了を待つ。
  const ready = syncAdmin(db, auth, config).then(() => auth).catch(() => {
    logger.error({ event: 'admin.sync.failed' }, '管理者の同期に失敗したため認証を停止しました')
    return null
  })
  const cleanupTimer = setInterval(() => {
    try {
      cleanupVenueRecords(db)
    } catch {
      logger.error({ event: 'venue.cleanup.failed' }, '入場記録とPIN試行記録の削除に失敗しました')
    }
  }, cleanupIntervalMs)
  cleanupTimer.unref()
  nitro.hooks.hook('request', (event) => {
    initializeRequestId(event)
    const context = event.req.context ??= {}
    context.db = db
    context.auth = ready
    context.trustedOrigins = trustedOrigins
    context.venue = venue
  })
  // HTTPサーバーが既存接続の終了を待つ間にソケットを閉じるため、close ではなく shutdown で実行する。
  nitro.hooks.hook('shutdown', () => {
    closeSockets()
  })
  nitro.hooks.hook('close', async () => {
    clearInterval(cleanupTimer)
    unsubscribe()
    await ready
    db.$client.close()
  })
})
