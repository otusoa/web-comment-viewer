import { createError, defineEventHandler, toWebRequest } from 'h3'
import { getClientIp } from '../../../utils/comment-rate-limit'

const allowed = new Set([
  'POST /api/auth/sign-in/username',
  'POST /api/auth/sign-out',
  'GET /api/auth/get-session',
])

export default defineEventHandler(async (event) => {
  const request = toWebRequest(event)
  const url = new URL(request.url)
  if (!allowed.has(`${request.method} ${url.pathname}`)) {
    throw createError({ statusCode: 404 })
  }
  // 初回ログインは Cookie がないため、ここでも送信元を確認する。
  const auth = event.context.auth
  if (request.method === 'POST' && request.headers.get('origin') !== new URL(auth.options.baseURL).origin) {
    throw createError({ statusCode: 403 })
  }
  // クライアントが指定した値は使わず、接続元から判定した IP で上書きする。
  request.headers.set('x-client-ip', getClientIp(event))
  const response = await auth.handler(request)
  response.headers.set('cache-control', 'no-store')
  return response
})
