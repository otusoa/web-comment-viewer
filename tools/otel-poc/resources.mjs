import { subscribe } from 'node:diagnostics_channel'
import { isMainThread, threadId } from 'node:worker_threads'

// Dockerの試験プロセスだけで利用し、リクエスト内容は記録しない。
function sample(stage) {
  console.log(stage, Date.now(), threadId, process.getActiveResourcesInfo().join(','))
}
subscribe('http.client.request.start', ({ request }) => {
  sample('request')
  request.once('close', () => sample('request.close'))
  request.once('timeout', () => sample('request.timeout'))
})
setInterval(() => sample('resources'), 250).unref()
if (isMainThread) {
  process.prependOnceListener('SIGTERM', () => sample('SIGTERM'))
  process.once('beforeExit', () => sample('beforeExit'))
  process.once('exit', () => sample('exit'))
}
