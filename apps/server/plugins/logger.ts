import { defineNitroPlugin } from 'nitropack/runtime'
import { logger } from '../utils/logger'

export default defineNitroPlugin((nitro) => {
  logger.info({ event: 'nitro.start' }, 'Nitro を起動しました')
  nitro.hooks.hook('close', () => {
    logger.info({ event: 'nitro.close' }, 'Nitro を終了します')
  })
})
