import { defineHandler } from 'h3'
import { listComments } from '../../utils/comment-store'
import { requireVenueSession } from '../../utils/venue-cookie'

export default defineHandler(event => {
  requireVenueSession(event)
  return listComments()
})
