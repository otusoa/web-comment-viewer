import { defineHandler, readValidatedBody } from 'h3'
import { z } from 'zod'
import { requireEmergencyOperator } from '../../../../utils/require-admin'
import { operatorActor } from '../../../../utils/operator-audit'

const command = z.strictObject({ accessVersion: z.number().int().nonnegative() })

export default defineHandler(async event => {
  const { accessVersion } = await readValidatedBody(event, command)
  await requireEmergencyOperator(event)
  return event.context.venue.clearDanmaku(accessVersion, operatorActor(event), event.context.requestId)
})
