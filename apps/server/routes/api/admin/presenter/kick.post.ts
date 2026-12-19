import { defineHandler, HTTPError } from 'h3'
import { kickPresenter } from '../../../../utils/socket-channels'

export default defineHandler(() => {
  if (!kickPresenter()) throw new HTTPError({ status: 409, message: '登壇者がいません' })
  return { kicked: true }
})
