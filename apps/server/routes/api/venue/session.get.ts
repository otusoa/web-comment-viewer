import { defineHandler, getCookie } from 'h3'
import { getRateLimitKey } from '../../../utils/comment-rate-limit'
import type { VenueSessionStatus } from 'shared'
import { getVenueSession } from '../../../utils/venue-cookie'
import { getAdminSession } from '../../../utils/require-admin'
import { adminId } from '../../../db/admin'

export default defineHandler(async (event): Promise<VenueSessionStatus> => {
  event.res.headers.set('cache-control', 'no-store')
  const { isOpen, pinEnabled } = event.context.venue.settings()
  const session = getVenueSession(event)
  const requiresPin = isOpen && !session && pinEnabled && (await getAdminSession(event))?.user.id !== adminId
  const browser = getCookie(event, 'cp_lt_browser')
  const check = requiresPin && browser
    ? event.context.venue.verifyPin(getRateLimitKey(event, browser))
    : undefined
  return {
    isOpen, pinEnabled, requiresPin, admitted: !!session, expiresAt: session?.expiresAt.toISOString() ?? null,
    retryAfter: check?.code === 'PIN_BLOCKED' ? check.retryAfter : undefined,
  }
})
