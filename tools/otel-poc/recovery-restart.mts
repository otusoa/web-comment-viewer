import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { recoveryBuffer } from './recovery-buffer.mts'

const endpoint = 'http://127.0.0.1:14321'

async function sender(phase: string, total: number) {
  const buffer = recoveryBuffer(endpoint + '/v1/logs', () => {})
  for (let id = 0; id < total; id++) buffer.add({ body: { stringValue: `poc.test.${phase}.${id}` } })
  if (phase === 'old') process.send!(buffer.state())
  else {
    const status = await buffer.shutdown()
    assert.equal(status.sent, total)
  }
}

async function run() {
  const sink = fork(new URL('./recovery-sink.mts', import.meta.url), ['14321'])
  try {
    await once(sink, 'message')
    const offline = once(sink, 'message')
    sink.send('offline')
    await offline
    const old = fork(new URL(import.meta.url), ['old'])
    const [buffered] = await once(old, 'message')
    const exited = once(old, 'exit')
    old.kill('SIGKILL')
    await exited
    const ready = once(sink, 'message')
    sink.send('ok')
    await ready
    const replacement = fork(new URL(import.meta.url), ['new'])
    const [code] = await once(replacement, 'exit')
    assert.equal(code, 0)
    const received = await fetch(endpoint).then(response => response.json())
    assert.deepEqual(received.phases, { new: 1 })
    console.log(JSON.stringify({ oldPid: old.pid, newPid: replacement.pid, buffered, received }))
  } finally {
    sink.kill()
  }
}

if (process.argv[2] === 'old') await sender('old', 10_000)
else if (process.argv[2] === 'new') await sender('new', 1)
else await run()
