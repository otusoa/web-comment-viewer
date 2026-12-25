import { getCookie, HTTPError, type H3Event } from 'h3'
import type { OperatorRole } from 'shared'
import { adminId } from '../db/admin'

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

export interface OperatorAuthContext {
  role: OperatorRole
  userId: string | null
  sessionId: string | null
  username: string | null
  displayName: string | null
}

export async function getOperatorSession(event: H3Event): Promise<OperatorRole | undefined> {
  const admin = await getAdminSession(event)
  const host = getCoHost(event)
  if (admin && host) throw new HTTPError({ status: 409 })
  if (admin) {
    const u = admin.user as typeof admin.user & {
      role?: string | null
      banned?: boolean | null
      username?: string | null
      displayUsername?: string | null
    }
    const role = u.role
    if (role !== 'admin' && role !== 'operator') throw new HTTPError({ status: 403 })
    if (role === 'admin' && u.id !== adminId) throw new HTTPError({ status: 403 })
    if (u.banned) throw new HTTPError({ status: 403 })
    event.context.operatorAuth = {
      role,
      userId: u.id,
      sessionId: admin.session.id,
      username: u.displayUsername ?? u.username ?? null,
      displayName: u.name ?? null,
    }
    return role
  }
  if (host) {
    event.context.operatorAuth = {
      role: 'cohost',
      userId: null,
      sessionId: host.id,
      username: null,
      displayName: null,
    }
    return 'cohost'
  }
  return undefined
}

export async function requireOperator(event: H3Event) {
  const role = await getOperatorSession(event)
  if (!role) throw new HTTPError({ status: 401 })
  event.context.operator = role
  return role
}

export async function requireAdmin(event: H3Event) {
  if (await requireOperator(event) !== 'admin') throw new HTTPError({ status: 403 })
}

export async function requireAccountOperator(event: H3Event) {
  const role = await requireOperator(event)
  if (role !== 'admin' && role !== 'operator') throw new HTTPError({ status: 403 })
  return role
}

declare module 'h3' {
  interface H3EventContext {
    operator: OperatorRole
    operatorAuth?: OperatorAuthContext
  }
}
