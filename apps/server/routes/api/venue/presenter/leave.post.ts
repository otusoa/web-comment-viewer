import { defineHandler, HTTPError, readValidatedBody } from 'h3'
import { z } from 'zod'
import { cancelReservation } from '../../../../utils/presenter-slot'
import { requireVenueSession } from '../../../../utils/venue-cookie'

const leave = z.strictObject({
  token: z.string().regex(/^[\w-]{43}$/),
  nextToken: z.string().regex(/^[\w-]{43}$/).optional(),
})

export default defineHandler(async event => {
  if (!event.context.trustedOrigins.has(event.req.headers.get('origin') ?? '')) {
    throw new HTTPError({ status: 403 })
  }
  const { token, nextToken } = await readValidatedBody(event, leave)
  const session = requireVenueSession(event)
  cancelReservation(session.id, token, nextToken)
  return new Response(null, { status: 204 })
})
