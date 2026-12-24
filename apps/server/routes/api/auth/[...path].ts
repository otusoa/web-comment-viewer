import { HTTPError, defineHandler, deleteCookie } from 'h3'
import { getClientIp } from '../../../utils/comment-rate-limit'
import { recheckAdmins } from '../../../utils/socket-channels'
import { verifyTurnstile } from '../../../utils/turnstile'
import { coHostCookie, getCoHost } from '../../../utils/require-admin'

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
    throw new HTTPError({ status: 403 })
  }
  // クライアントが指定した値は使わず、接続元から判定した IP で上書きする。
  if (url.pathname === '/api/auth/sign-in/username') {
    if (getCoHost(event)) throw new HTTPError({ status: 409 })
    await verifyTurnstile(event, 'admin_login')
    request.headers.delete('x-turnstile-token')
  }
  // 共有シークレットの検証結果で上書きし、未検証の転送元を認証に渡さない。
  request.headers.set('cf-connecting-ip', getClientIp(event))
  const response = await auth.handler(request)
  // 別タブで同時にログインした場合、最後に届いた成功応答のロールだけを残す。
  if (url.pathname === '/api/auth/sign-in/username' && response.ok) {
    deleteCookie(event, coHostCookie, { path: '/' })
  }
  if (url.pathname === '/api/auth/sign-out') await recheckAdmins()
  response.headers.set('cache-control', 'no-store')
  return response
})
