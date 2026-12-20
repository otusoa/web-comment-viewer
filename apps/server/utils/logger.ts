import { randomUUID } from 'node:crypto'
import { pino } from 'pino'

export const logger = pino({
  name: 'cp-lt',
  level: process.env.LOG_LEVEL || 'info',
  // 開発中の再読み込みでは同じプロセス内で Nitro が起動し直すことがある。
  base: { pid: process.pid, instanceId: randomUUID() },
  timestamp: pino.stdTimeFunctions.isoTime,
})
