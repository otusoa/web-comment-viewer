import { defineHandler, HTTPError, readValidatedBody } from 'h3'
import { z } from 'zod'
import { cancelReservation } from '../../../../utils/presenter-slot'
import { requireVenueSession } from '../../../../utils/venue-cookie'

const leave = z.strictObject({ token: z.string().regex(/^[\w-]{43}$/) })

export default defineHandler(async event => {
  if (event.req.headers.get('origin') !== new URL(process.env.BETTER_AUTH_URL!).origin) {
    throw new HTTPError({ status: 403 })
  }
  const { token } = await readValidatedBody(event, leave)
  const session = requireVenueSession(event)
  cancelReservation(session.id, token)
  return new Response(null, { status: 204 })
})
