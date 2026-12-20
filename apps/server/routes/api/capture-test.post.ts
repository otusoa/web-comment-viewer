import { defineHandler } from 'h3'
import { verifyTurnstile } from '../../utils/turnstile'

export default defineHandler(async event => {
  await verifyTurnstile(event, 'capture_test')
  return { verified: true }
})
