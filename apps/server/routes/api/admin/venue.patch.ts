import { defineHandler, HTTPError, readValidatedBody } from 'h3'
import { requireOperator } from '../../../utils/require-admin'
import { operatorActor, writeOperatorAudit } from '../../../utils/operator-audit'
import { z } from 'zod'

const changes = z.strictObject({
  revision: z.number().int().nonnegative(),
  isOpen: z.boolean().optional(),
  pinEnabled: z.boolean().optional(),
}).refine(body => body.isOpen !== undefined || body.pinEnabled !== undefined)

export default defineHandler(async event => {
  const input = await readValidatedBody(event, changes)
  const role = await requireOperator(event)
  if (role === 'cohost' && input.pinEnabled !== undefined) {
    // PIN設定の変更は共同ホストに許可しない。この拒否も監査へ一度だけ記録する。
    writeOperatorAudit(event, 'authz.access.denied', 'venue.update', { reason: 'insufficient_permission', transport: 'http' })
    throw new HTTPError({ status: 403 })
  }
  return event.context.venue.update(input, event.context.requestId, operatorActor(event))
})
