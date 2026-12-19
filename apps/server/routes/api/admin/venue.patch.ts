import { defineHandler, readValidatedBody } from 'h3'
import { z } from 'zod'

const changes = z.strictObject({
  revision: z.number().int().nonnegative(),
  isOpen: z.boolean().optional(),
  pinEnabled: z.boolean().optional(),
}).refine(body => body.isOpen !== undefined || body.pinEnabled !== undefined)

export default defineHandler(async event => {
  const input = await readValidatedBody(event, changes)
  return event.context.venue.update(input)
})
