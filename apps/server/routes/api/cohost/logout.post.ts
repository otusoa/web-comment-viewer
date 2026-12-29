import { defineHandler, deleteCookie, HTTPError } from 'h3'
import { coHostCookie, getCoHost } from '../../../utils/require-admin'
import { writeOperatorAudit } from '../../../utils/operator-audit'

export default defineHandler(event => {
  const origin = event.req.headers.get('origin')
  if (!event.context.trustedOrigins.has(origin ?? '')) {
    // 既存のOrigin検証で拒否が確定した地点で一度だけ記録する。
    writeOperatorAudit(event, 'origin.rejected', 'cohost.logout', { reason: origin ? 'untrusted' : 'missing', transport: 'http' })
    throw new HTTPError({ status: 403 })
  }
  const host = getCoHost(event)
  if (host) event.context.venue.coHosts.logout(host.id, event.context.requestId)
  deleteCookie(event, coHostCookie, { path: '/' })
  return { ok: true }
})
