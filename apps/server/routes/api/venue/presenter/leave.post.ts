import { defineHandler, HTTPError, readValidatedBody } from 'h3'
import { z } from 'zod'
import { cancelReservation } from '../../../../utils/presenter-slot'
import { requireVenueSession } from '../../../../utils/venue-cookie'
import { writeOperatorAudit } from '../../../../utils/operator-audit'

const leave = z.strictObject({
  token: z.string().regex(/^[\w-]{43}$/),
  nextToken: z.string().regex(/^[\w-]{43}$/).optional(),
})

export default defineHandler(async event => {
  const origin = event.req.headers.get('origin')
  if (!event.context.trustedOrigins.has(origin ?? '')) {
    // 対応する元操作が一覧にないため、operationは付けずに理由だけ記録する。
    writeOperatorAudit(event, 'origin.rejected', undefined, { reason: origin ? 'untrusted' : 'missing', transport: 'http' })
    throw new HTTPError({ status: 403 })
  }
  const { token, nextToken } = await readValidatedBody(event, leave)
  const session = requireVenueSession(event)
  cancelReservation(session.id, token, nextToken)
  return new Response(null, { status: 204 })
})
