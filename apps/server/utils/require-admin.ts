import { HTTPError, type H3Event } from 'h3'
import { adminId } from '../db/admin'

export async function getAdminSession(event: H3Event) {
  const auth = await event.context.auth
  if (!auth) throw new HTTPError({ status: 503 })
  if (!['GET', 'HEAD'].includes(event.req.method) &&
      event.req.headers.get('origin') !== new URL(auth.options.baseURL).origin) {
    throw new HTTPError({ status: 403 })
  }

  const { response, headers } = await auth.api.getSession({
    headers: event.req.headers,
    returnHeaders: true,
  })
  // 更新・失効時の Cookie を管理 API のレスポンスにも反映する。
  for (const cookie of headers.getSetCookie()) {
    event.res.headers.append('set-cookie', cookie)
  }
  event.res.headers.set('cache-control', 'no-store')
  return response
}

export async function requireAdmin(event: H3Event) {
  const response = await getAdminSession(event)
  if (!response) throw new HTTPError({ status: 401 })
  if (response.user.id !== adminId) throw new HTTPError({ status: 403 })
  return response
}
