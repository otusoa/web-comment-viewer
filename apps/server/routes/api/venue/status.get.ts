import { defineHandler } from 'h3'
import type { VenueStatus } from 'shared'

export default defineHandler((event): VenueStatus => {
  event.res.headers.set('cache-control', 'no-store')
  const { isOpen, pinEnabled, commentsPaused } = event.context.venue.settings()
  return { isOpen, pinEnabled, commentsPaused }
})
