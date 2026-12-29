import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { setImmediate as yieldTurn, setTimeout as wait } from 'node:timers/promises'
import { recoveryBuffer, type CollectorConnection } from './recovery-buffer.mts'

const [mode = 'ok', count = '10000', size = '256'] = process.argv.slice(2)
const total = Number(count)
const port = 14319
const endpoint = `http://127.0.0.1:${port}`
const sink = fork(new URL('./recovery-sink.mts', import.meta.url), [String(port)])
await once(sink, 'message')

async function setMode(value: string) {
  const reply = once(sink, 'message')
  sink.send(value)
  await reply
}

try {
  const outage = ['30', '60', 'worker'].includes(mode)
  await setMode(outage ? 'offline' : mode)
  const states: CollectorConnection[] = []
  const buffer = recoveryBuffer(endpoint + '/v1/logs', ({ connection }) => states.push(connection))
  const startedAt = performance.now()
  const initialMemory = process.memoryUsage()
  const peak = { rss: initialMemory.rss, heapUsed: initialMemory.heapUsed, external: initialMemory.external }
  const cpuStart = process.cpuUsage()

  function sample() {
    const memory = process.memoryUsage()
    for (const key of ['rss', 'heapUsed', 'external'] as const) peak[key] = Math.max(peak[key], memory[key])
  }

  const sampling = setInterval(sample, 20)
  const payload = 'a'.repeat(Number(size))
  for (let index = 0; index < total; index++) {
    buffer.add({
      body: { stringValue: `poc.test.load.${index}` },
      attributes: [{ key: 'poc.payload', value: { stringValue: payload } }],
    })
    if (index % 128 === 127) await yieldTurn()
  }
  sample()
  const productionMs = Math.round(performance.now() - startedAt)
  const cpuAtProduction = process.cpuUsage(cpuStart)
  if (mode === 'worker') {
    buffer.failWorker()
    await wait(300)
  } else if (outage) {
    await wait(Math.max(0, Number(mode) * 1000 - (performance.now() - startedAt)))
  } else {
    const drainDeadline = performance.now() + 5000
    while (buffer.state().records && performance.now() < drainDeadline) await wait(25)
  }

  if (outage) {
    await setMode('ok')
    await wait(5000)
  }
  const beganShutdown = performance.now()
  const status = await buffer.shutdown()
  const shutdownMs = Math.round(performance.now() - beganShutdown)
  clearInterval(sampling)
  if (!outage) await setMode('ok')
  const received = await fetch(endpoint).then(response => response.json())
  const dropped = status.droppedFull + status.droppedExpired + status.droppedRejected + status.droppedStopped
  assert.equal(status.sent + dropped, total)
  assert.ok(status.peakBytes <= status.limits.bytes)
  assert.ok(status.peakRecords <= status.limits.records)
  if (mode === 'worker') assert.equal(status.workerExits, 1)
  const cpu = process.cpuUsage(cpuStart)
  console.log(JSON.stringify({
    mode, total, payloadBytes: Number(size), initialMemory, peak,
    productionMs, producerCpuMs: Math.round((cpuAtProduction.user + cpuAtProduction.system) / 1000),
    cpuMs: Math.round((cpu.user + cpu.system) / 1000),
    elapsedMs: Math.round(performance.now() - startedAt), shutdownMs, ...status, dropped, ...received,
    missing: total - received.unique, states,
  }))
} finally {
  sink.kill()
}
