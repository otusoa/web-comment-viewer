import { defineHandler, readValidatedBody } from 'h3'
import { z } from 'zod'
import { requireAccountOperator } from '../../../../utils/require-admin'

const regenerate = z.strictObject({ revision: z.number().int().nonnegative() })

export default defineHandler(async event => {
  const { revision } = await readValidatedBody(event, regenerate)
  await requireAccountOperator(event)
  return event.context.venue.regenerate(revision)
})
