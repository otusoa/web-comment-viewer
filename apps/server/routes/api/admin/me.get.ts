import { defineHandler } from 'h3'
import type { AdminAccountInfo } from 'shared'
import { requireOperator } from '../../../utils/require-admin'

export default defineHandler(async (event): Promise<AdminAccountInfo> => {
  const role = await requireOperator(event)
  const authInfo = event.context.operatorAuth
  return {
    role,
    id: authInfo?.userId ?? null,
    username: authInfo?.username ?? null,
    displayName: authInfo?.displayName ?? null,
  }
})
