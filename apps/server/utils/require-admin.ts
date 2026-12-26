import { getCookie, HTTPError, type H3Event } from 'h3'
import type { OperatorRole } from 'shared'
import type { AdminStats } from 'shared'

export async function getAdminSession(event: H3Event) {
  const auth = await event.context.auth
  if (!auth) throw new HTTPError({ status: 503 })
  if (!['GET', 'HEAD'].includes(event.req.method) &&
      !event.context.trustedOrigins.has(event.req.headers.get('origin') ?? '')) {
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

export const coHostCookie = 'cp_lt_cohost'

export function getCoHost(event: H3Event) {
  return event.context.venue.coHosts.find(getCookie(event, coHostCookie))
}

export async function getOperatorSession(event: H3Event): Promise<OperatorRole | undefined> {
  const admin = await getAdminSession(event)
  const host = getCoHost(event)
  if (admin && host) throw new HTTPError({ status: 409 })
  if (admin) {
    const { role, id, name, displayUsername } = admin.user
    if ((role !== 'admin' && role !== 'operator') || admin.user.banned || !displayUsername ||
        !event.context.venue.sessions.sourceExpiry(role, admin.session.id, id)) throw new HTTPError({ status: 401 })
    event.context.identity = { id, name, username: displayUsername }
    event.context.sourceId = admin.session.id
    return role
  }
  event.context.sourceId = host?.id
  return host ? 'cohost' : undefined
}

export async function requireOperator(event: H3Event) {
  const role = await getOperatorSession(event)
  if (!role) throw new HTTPError({ status: 401 })
  event.context.operator = role
  return role
}

export async function requireAccount(event: H3Event) {
  if (await requireOperator(event) === 'cohost') throw new HTTPError({ status: 403 })
  return event.context.identity!
}

export async function requireEmergencyOperator(event: H3Event) {
  const role = await requireOperator(event)
  if (role === 'operator') throw new HTTPError({ status: 403 })
  return role
}

export async function requireAdmin(event: H3Event) {
  if (await requireOperator(event) !== 'admin') throw new HTTPError({ status: 403 })
}

declare module 'h3' {
  interface H3EventContext {
    sourceId?: string
    identity?: AdminStats['identity']
    operator: OperatorRole
  }
}
