import { definePlugin } from 'nitro'
import { logger, logProvider } from '../utils/logger'

export default definePlugin((nitro) => {
  logger.info({ event: 'nitro.start' }, 'Nitro を起動しました')
  nitro.hooks.hook('close', async () => {
    logger.info({ event: 'nitro.close' }, 'Nitro を終了します')
    if (!logProvider) return
    // 通常の通信期限とは独立して、終了フックで待つ時間だけを制限する。
    let timer: NodeJS.Timeout | undefined
    try {
      await Promise.race([
        logProvider.shutdown(),
        new Promise<void>((resolve) => {
          timer = setTimeout(() => {
            logger.warn({ event: 'otlp.shutdown.timeout' }, 'ログ転送の終了待ちを打ち切りました')
            resolve()
          }, 1000)
        }),
      ])
    } catch {
      logger.warn({ event: 'otlp.shutdown.failed' }, 'ログ転送の終了に失敗しました')
    } finally {
      clearTimeout(timer)
    }
  })
})
