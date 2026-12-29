import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { setImmediate as yieldTurn } from 'node:timers/promises'

const { LoggerProvider, BatchLogRecordProcessor } = createRequire(import.meta.url)('@opentelemetry/sdk-logs')
let accepted = 0
let bytes = 0
let release: (() => void) | undefined
const exporter = {
  export(records: { body: string }[], callback: (result: { code: number }) => void) {
    accepted += records.length
    bytes += records.reduce((sum, record) => sum + Buffer.byteLength(record.body), 0)
    if (!release) release = () => callback({ code: 0 })
    else callback({ code: 0 })
  },
  async shutdown() {},
  async forceFlush() { release?.() },
}
const provider = new LoggerProvider({ processors: [new BatchLogRecordProcessor({ exporter })] })
const logger = provider.getLogger('baseline')
for (let index = 0; index < 3000; index++) logger.emit({ body: String(index).padEnd(16384, 'x') })
await yieldTurn()
await provider.forceFlush()
await provider.shutdown()
assert.equal(accepted, 2560)
assert.equal(bytes, 40 * 1024 ** 2)
console.log(JSON.stringify({ emitted: 3000, accepted, dropped: 3000 - accepted, bodyBytes: bytes }))
