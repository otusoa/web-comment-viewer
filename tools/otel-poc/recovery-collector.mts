import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { recoveryBuffer } from './recovery-buffer.mts'

const [endpoint, statsUrl] = process.argv.slice(2)
const buffer = recoveryBuffer(endpoint, state => console.error(JSON.stringify(state)))
for (let id = 0; id < 10_000; id++) {
  buffer.add({
    body: { stringValue: 'PoC' },
    attributes: [{ key: 'event', value: { stringValue: `poc.test.collector.${id}` } }],
  })
}
await wait(38_000)
const status = await buffer.shutdown()
const received = await fetch(statsUrl).then(response => response.json())
assert.equal(status.sent, 2048)
assert.equal(received.phases.collector, 2048)
assert.equal(received.duplicates, 0)
console.log(JSON.stringify({ status, received }))
