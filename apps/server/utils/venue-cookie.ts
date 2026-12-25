import { deleteCookie, getCookie, setCookie, HTTPError, type H3Event } from 'h3'
import { entryLifetimeSeconds } from '../db/venue-session'

const cookieName = 'cp_lt_venue'

function attributes() {
  return {
    // コメント API と WebSocket の両方で利用する。
    path: '/',
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.BETTER_AUTH_URL?.startsWith('https:'),
  }
}

export function issueVenueCookie(event: H3Event, method: import('shared').OperatorRole | 'disabled' | 'pin' = 'pin') {
  const independent = method === 'disabled' || method === 'pin'
  const token = event.context.venue.sessions.issue(method, independent ? undefined : event.context.sourceId,
    independent ? undefined : event.context.identity?.id)
  setCookie(event, cookieName, token, { ...attributes(), maxAge: entryLifetimeSeconds })
}

export function getVenueSession(event: H3Event) {
  const token = getCookie(event, cookieName)
  const session = event.context.venue.sessions.find(token)
  if (token && !session) deleteCookie(event, cookieName, attributes())
  return session
}

export function requireVenueSession(event: H3Event) {
  event.res.headers.set('cache-control', 'no-store')
  const session = getVenueSession(event)
  if (!session) {
    const code = event.context.venue.settings().isOpen ? 'ENTRY_REQUIRED' : 'VENUE_CLOSED'
    throw new HTTPError({ status: 403, data: { code } })
  }
  return session
}
