import { defineHandler } from 'h3'
import { writeOperatorAudit } from '../../../utils/operator-audit'

export default defineHandler(event => {
  const result = event.context.venue.reveal()
  // 機密情報を返した読み取りとして、結果が確定した地点で一度だけ記録する。
  writeOperatorAudit(event, 'admin.action.completed', 'venue.pin.view')
  return result
})
