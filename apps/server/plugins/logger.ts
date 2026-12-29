import { definePlugin } from 'nitro'
import { logger, shutdownLogs } from '../utils/logger'

export default definePlugin((nitro) => {
  logger.info({ event: 'nitro.start' }, 'Nitro を起動しました')
  nitro.hooks.hook('shutdown', ({ waitUntil }) => {
    waitUntil(shutdownLogs())
  })
  nitro.hooks.hook('close', async () => {
    const flushing = shutdownLogs()
    logger.info({ event: 'nitro.close' }, 'Nitro を終了します')
    await flushing
  })
})
