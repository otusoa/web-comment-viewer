import { once } from 'node:events'
import { createRequire } from 'node:module'
const { pino } = createRequire('/app/.output/server/index.mjs')('pino')
const logger = pino({}, { write: (line: string) => process.stdout.write(line) })
const [phase, count, bytes] = process.argv.slice(2)
const msg = 'x'.repeat(Number(bytes))

for (let id = 0; id < Number(count); id++) {
  logger.info({ event: `poc.test.${phase}.${id}` }, msg)
  if (process.stdout.writableNeedDrain) await once(process.stdout, 'drain')
}
