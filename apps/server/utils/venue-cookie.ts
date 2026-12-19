import { deleteCookie, getCookie, setCookie, type H3Event } from 'h3'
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

export function issueVenueCookie(event: H3Event) {
  const token = event.context.venue.sessions.issue()
  setCookie(event, cookieName, token, { ...attributes(), maxAge: entryLifetimeSeconds })
}

export function getVenueSession(event: H3Event) {
  const token = getCookie(event, cookieName)
  const session = event.context.venue.sessions.find(token)
  if (token && !session) deleteCookie(event, cookieName, attributes())
  return session
}
