import { defineHandler, readValidatedBody } from 'h3'
import { z } from 'zod'
import { requireAdmin } from '../../../../utils/require-admin'

const regenerate = z.strictObject({ revision: z.number().int().nonnegative() })

export default defineHandler(async event => {
  const { revision } = await readValidatedBody(event, regenerate)
  await requireAdmin(event)
  return event.context.venue.regenerate(revision)
})
