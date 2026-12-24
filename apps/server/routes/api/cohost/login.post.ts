import { defineHandler, getCookie, HTTPError, readValidatedBody, setCookie } from 'h3'
import { z } from 'zod'
import { runLogin } from '../../../utils/operator-login'
import { newToken } from '../../../db/venue-session'
import { getClientIp } from '../../../utils/comment-rate-limit'
import { coHostCookie, getOperatorSession } from '../../../utils/require-admin'
import { verifyTurnstile } from '../../../utils/turnstile'

export default defineHandler(async event => {
  const hosts = event.context.venue.coHosts
  const version = hosts.version()
  const { pin } = await readValidatedBody(event, z.strictObject({ pin: z.string().max(128) }))
  if (await getOperatorSession(event)) throw new HTTPError({ status: 409 })
  return runLogin(event, async () => {
    await verifyTurnstile(event, 'cohost_login')
    const options = {
      httpOnly: true, sameSite: 'lax' as const,
      secure: process.env.BETTER_AUTH_URL?.startsWith('https:'),
    }
    let browser = getCookie(event, 'cp_lt_host_browser')
    if (!browser || !/^[\w-]{43}$/.test(browser)) {
      browser = newToken()
      setCookie(event, 'cp_lt_host_browser', browser, { ...options, path: '/api/cohost' })
    }
    const keys = ['cohost:ip:' + getClientIp(event), 'cohost:browser:' + browser]
    const result = hosts.login(keys, /^[a-zA-Z2-9]{12}$/.test(pin) ? pin.toUpperCase() : '', version)
    if (result.code === 'PIN_BLOCKED') {
      event.res.headers.set('retry-after', String(result.retryAfter))
      event.res.status = 429
      return result
    }
    if (result.code !== 'OK') throw new HTTPError({ status: 401 })
    setCookie(event, coHostCookie, result.token, { ...options, path: '/', expires: result.expiresAt ?? undefined })
    return { role: 'cohost' }
  })
})
