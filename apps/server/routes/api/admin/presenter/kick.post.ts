import { defineHandler, HTTPError } from 'h3'
import { kickPresenter } from '../../../../utils/socket-channels'
import { operatorActor } from '../../../../utils/operator-audit'

export default defineHandler(event => {
  if (!kickPresenter(event.context.requestId, operatorActor(event))) throw new HTTPError({ status: 409, message: '登壇者がいません' })
  return { kicked: true }
})
