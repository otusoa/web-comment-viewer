import { subscribe } from 'node:diagnostics_channel'
import fs from 'node:fs'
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
  if (process.env.POC_TERM_ON_ADMIN_LOG === '1') {
    // ヘルスが通っても管理者の初期化は進行中の場合がある。3件目のログを待つ。
    let scheduled = false
    const watch = (write) => function (fd, data, ...args) {
      const result = write.call(this, fd, data, ...args)
      if (!scheduled && fd === 1 && String(data).includes('"event":"admin.created"')) {
        scheduled = true
        setImmediate(() => process.kill(process.pid, 'SIGTERM'))
      }
      return result
    }
    fs.write = watch(fs.write)
    fs.writeSync = watch(fs.writeSync)
  }
}
