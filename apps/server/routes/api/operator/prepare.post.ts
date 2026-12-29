import { defineHandler, HTTPError } from 'h3'
import { prepareLogin } from '../../../utils/operator-login'
import { writeOperatorAudit } from '../../../utils/operator-audit'

export default defineHandler(event => {
  const origin = event.req.headers.get('origin')
  if (!event.context.trustedOrigins.has(origin ?? '')) {
    // 準備受付は非監査操作のため、operationは付けずに理由だけ記録する。
    writeOperatorAudit(event, 'origin.rejected', undefined, { reason: origin ? 'untrusted' : 'missing', transport: 'http' })
    throw new HTTPError({ status: 403 })
  }
  event.res.headers.set('cache-control', 'no-store')
  prepareLogin(event)
  return { ok: true }
})
