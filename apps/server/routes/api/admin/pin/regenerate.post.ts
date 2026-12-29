import { defineHandler, readValidatedBody } from 'h3'
import { z } from 'zod'
import { requireAccount } from '../../../../utils/require-admin'
import { operatorActor } from '../../../../utils/operator-audit'

const regenerate = z.strictObject({ revision: z.number().int().nonnegative() })

export default defineHandler(async event => {
  const { revision } = await readValidatedBody(event, regenerate)
  await requireAccount(event)
  return event.context.venue.regenerate(revision, event.context.requestId, operatorActor(event))
})
