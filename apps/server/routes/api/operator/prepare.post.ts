import { defineHandler, HTTPError } from 'h3'
import { prepareLogin } from '../../../utils/operator-login'

export default defineHandler(event => {
  if (!event.context.trustedOrigins.has(event.req.headers.get('origin') ?? '')) {
    throw new HTTPError({ status: 403 })
  }
  event.res.headers.set('cache-control', 'no-store')
  prepareLogin(event)
  return { ok: true }
})
