import { defineHandler, getCookie, HTTPError, readValidatedBody, setCookie } from 'h3'
import { z } from 'zod'
import { runLogin } from '../../../utils/operator-login'
import { newToken } from '../../../db/venue-session'
import { getClientIp } from '../../../utils/comment-rate-limit'
import { coHostCookie, getOperatorSession } from '../../../utils/require-admin'
import { verifyTurnstile } from '../../../utils/turnstile'
import { writeOperatorAudit } from '../../../utils/operator-audit'

export default defineHandler(async event => {
  const hosts = event.context.venue.coHosts
  const version = hosts.version()
  const { pin } = await readValidatedBody(event, z.strictObject({ pin: z.string().max(128) }))
  if (await getOperatorSession(event, 'cohost.login')) throw new HTTPError({ status: 409 })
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
    const keys = { ip: getClientIp(event), browser }
    const result = hosts.login(keys, /^[a-zA-Z2-9]{12}$/.test(pin) ? pin.toUpperCase() : '', version, event.context.requestId)
    if (result.code === 'PIN_BLOCKED') {
      // 既存のPIN試行制限の適用だけを記録し、応答は変えない。
      writeOperatorAudit(event, 'rate_limit.blocked', 'cohost.login', { transport: 'http' })
      event.res.headers.set('retry-after', String(result.retryAfter))
      event.res.status = 429
      return result
    }
    if (result.code !== 'OK') {
      // PIN不一致は資格情報拒否として、既存の401と60秒集約を維持したまま記録する。
      if (result.code === 'PIN_INVALID') {
        writeOperatorAudit(event, 'auth.login.rejected', 'cohost.login', { reason: 'invalid_credential', transport: 'http' })
      }
      throw new HTTPError({ status: 401 })
    }
    setCookie(event, coHostCookie, result.token, { ...options, path: '/', expires: result.expiresAt ?? undefined })
    return { role: 'cohost' }
  })
})
