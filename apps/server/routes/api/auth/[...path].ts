import { HTTPError, defineHandler } from 'h3'
import { getClientIp } from '../../../utils/comment-rate-limit'
import { recheckAdmins } from '../../../utils/socket-channels'
import { verifyTurnstile } from '../../../utils/turnstile'
import { runLogin } from '../../../utils/operator-login'
import { getOperatorSession } from '../../../utils/require-admin'
import { captureLogoutActor, recordLogout } from '../../../utils/auth-audit'
import { writeOperatorAudit } from '../../../utils/operator-audit'

const allowed = new Set([
  'POST /api/auth/sign-in/username',
  'POST /api/auth/sign-out',
  'GET /api/auth/get-session',
])

export default defineHandler(async (event) => {
  const request = event.req
  const url = new URL(request.url)
  if (!allowed.has(`${request.method} ${url.pathname}`)) {
    throw new HTTPError({ status: 404 })
  }
  // 初回ログインは Cookie がないため、ここでも送信元を確認する。
  const auth = await event.context.auth
  if (!auth) throw new HTTPError({ status: 503 })
  if (request.method === 'POST' && !event.context.trustedOrigins.has(request.headers.get('origin') ?? '')) {
    writeOperatorAudit(event, 'origin.rejected', url.pathname === '/api/auth/sign-in/username' ? 'login' : 'logout', {
      reason: request.headers.get('origin') ? 'untrusted' : 'missing', transport: 'http',
    })
    throw new HTTPError({ status: 403 })
  }
  // 共有シークレットで検証したIPだけを認証に渡す。
  request.headers.set('cf-connecting-ip', getClientIp(event))
  if (url.pathname === '/api/auth/sign-in/username') {
    if (await getOperatorSession(event)) throw new HTTPError({ status: 409 })
    return runLogin(event, async () => {
      await verifyTurnstile(event, 'admin_login')
      request.headers.delete('x-turnstile-token')
      const response = await auth.handler(request)
      if (response.status === 429) writeOperatorAudit(event, 'rate_limit.blocked', 'login', { transport: 'http' })
      response.headers.set('cache-control', 'no-store')
      return response
    })
  }
  const actor = url.pathname === '/api/auth/sign-out' ? await captureLogoutActor(event) : undefined
  const response = await auth.handler(request)
  if (url.pathname === '/api/auth/sign-out') recordLogout(event, actor, response)
  if (url.pathname === '/api/auth/sign-out') await recheckAdmins()
  response.headers.set('cache-control', 'no-store')
  return response
})
