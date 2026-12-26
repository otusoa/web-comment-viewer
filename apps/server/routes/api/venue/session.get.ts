import { defineHandler, getCookie } from 'h3'
import { getRateLimitKey } from '../../../utils/comment-rate-limit'
import type { VenueSessionStatus } from 'shared'
import { getVenueSession } from '../../../utils/venue-cookie'
import { getOperatorSession } from '../../../utils/require-admin'

export default defineHandler(async (event): Promise<VenueSessionStatus> => {
  event.res.headers.set('cache-control', 'no-store')
  let state = event.context.venue.settings()
  let session = getVenueSession(event)
  let requiresPin = state.isOpen && !session && state.pinEnabled
  if (requiresPin) {
    const operator = await getOperatorSession(event)
    state = event.context.venue.settings()
    session = getVenueSession(event)
    requiresPin = state.isOpen && !session && state.pinEnabled && !operator
  }
  const browser = getCookie(event, 'cp_lt_browser')
  const check = requiresPin && browser
    ? event.context.venue.verifyPin(getRateLimitKey(event, browser))
    : undefined
  const { isOpen, pinEnabled, commentsPaused } = state
  return {
    isOpen, pinEnabled, commentsPaused,
    requiresPin, admitted: !!session, expiresAt: session?.expiresAt.toISOString() ?? null,
    retryAfter: check?.code === 'PIN_BLOCKED' ? check.retryAfter : undefined,
  }
})
