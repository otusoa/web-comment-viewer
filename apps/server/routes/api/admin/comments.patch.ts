import { defineHandler, readValidatedBody } from 'h3'
import { z } from 'zod'
import { requireEmergencyOperator } from '../../../utils/require-admin'
import { operatorActor } from '../../../utils/operator-audit'

const changes = z.strictObject({ accessVersion: z.number().int().nonnegative(), paused: z.boolean() })

export default defineHandler(async event => {
  const { accessVersion, paused } = await readValidatedBody(event, changes)
  await requireEmergencyOperator(event)
  return event.context.venue.setCommentsPaused(accessVersion, paused, operatorActor(event), event.context.requestId)
})
