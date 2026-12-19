import { definePlugin } from 'nitro'
import { openDatabase } from '../db'
import { createAuth } from '../db/auth'
import { createVenueService } from '../db/venue'
import { readAdminConfig, syncAdmin } from '../db/admin'
import { logger } from '../utils/logger'
import { closeSockets } from '../utils/socket-channels'

export default definePlugin((nitro) => {
  const config = readAdminConfig()
  const db = openDatabase()
  const venue = createVenueService(db)
  const auth = createAuth(db)
  // 管理者の同期中は認証処理と終了処理で完了を待つ。
  const ready = syncAdmin(db, auth, config).then(() => auth).catch(() => {
    logger.error({ event: 'admin.sync.failed' }, '管理者の同期に失敗したため認証を停止しました')
    return null
  })
  nitro.hooks.hook('request', (event) => {
    const context = event.req.context ??= {}
    context.auth = ready
    context.venue = venue
  })
  nitro.hooks.hook('close', async () => {
    closeSockets()
    await ready
    db.$client.close()
  })
})
