import { defineHandler } from 'h3'
import type { VenueSessionStatus } from 'shared'
import { getVenueSession } from '../../../utils/venue-cookie'

export default defineHandler((event): VenueSessionStatus => {
  event.res.headers.set('cache-control', 'no-store')
  const { isOpen, pinEnabled } = event.context.venue.settings()
  const session = getVenueSession(event)
  return { isOpen, pinEnabled, admitted: !!session, expiresAt: session?.expiresAt.toISOString() ?? null }
})
