import { definePlugin } from 'nitro'
import { turnstileConfig } from '../utils/turnstile'
import { openDatabase } from '../db'
import { createAuth } from '../db/auth'
import { createVenueService } from '../db/venue'
import { readAdminConfig, syncAdmin } from '../db/admin'
import { logger } from '../utils/logger'
import { broadcastAdminStats, closeSockets } from '../utils/socket-channels'
import { onStatsChange } from '../utils/stats-events'

export default definePlugin((nitro) => {
  turnstileConfig()
  const config = readAdminConfig()
  const db = openDatabase()
  const venue = createVenueService(db)
  const auth = createAuth(db)
  const trustedOrigins = new Set(auth.options.trustedOrigins)
  const unsubscribe = onStatsChange(() => broadcastAdminStats(venue.settings))
  // 管理者の同期中は認証処理と終了処理で完了を待つ。
  const ready = syncAdmin(db, auth, config).then(() => auth).catch(() => {
    logger.error({ event: 'admin.sync.failed' }, '管理者の同期に失敗したため認証を停止しました')
    return null
  })
  nitro.hooks.hook('request', (event) => {
    const context = event.req.context ??= {}
    context.auth = ready
    context.trustedOrigins = trustedOrigins
    context.venue = venue
  })
  nitro.hooks.hook('close', async () => {
    unsubscribe()
    closeSockets()
    await ready
    db.$client.close()
  })
})
