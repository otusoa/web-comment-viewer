import { defineHandler, readValidatedBody } from 'h3'
import { z } from 'zod'
import { requireAccount } from '../../../utils/require-admin'
import { operatorActor } from '../../../utils/operator-audit'

const change = z.strictObject({
  revision: z.number().int().nonnegative(),
  hours: z.union([z.literal(1), z.literal(6), z.literal(12), z.literal(24), z.literal('untilClose'), z.null()]),
})

export default defineHandler(async event => {
  const { revision, hours } = await readValidatedBody(event, change)
  await requireAccount(event)
  return event.context.venue.coHosts.change(revision, hours, event.context.requestId, operatorActor(event))
})
