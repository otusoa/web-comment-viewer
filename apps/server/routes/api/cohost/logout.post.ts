import { defineHandler, deleteCookie, HTTPError } from 'h3'
import { coHostCookie, getCoHost } from '../../../utils/require-admin'

export default defineHandler(event => {
  if (!event.context.trustedOrigins.has(event.req.headers.get('origin') ?? '')) {
    throw new HTTPError({ status: 403 })
  }
  const host = getCoHost(event)
  if (host) event.context.venue.coHosts.logout(host.id, event.context.requestId)
  deleteCookie(event, coHostCookie, { path: '/' })
  return { ok: true }
})
