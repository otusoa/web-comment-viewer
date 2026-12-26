import { subscribe } from 'node:diagnostics_channel'

// Dockerの試験プロセスだけで利用し、リクエスト内容は記録しない。
function sample(stage) {
  console.log(stage, Date.now(), process.getActiveResourcesInfo().join(','))
}
subscribe('http.client.request.start', ({ request }) => {
  sample('request')
  request.once('close', () => sample('request.close'))
  request.once('timeout', () => sample('request.timeout'))
})
setInterval(() => sample('resources'), 1000).unref()
process.once('beforeExit', () => sample('beforeExit'))
