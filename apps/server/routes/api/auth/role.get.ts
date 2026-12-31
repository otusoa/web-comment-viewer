import { defineHandler, HTTPError } from 'h3'
import { getOperatorSession } from '../../../utils/require-admin'

export default defineHandler(async (event) => {
  event.res.headers.set('cache-control', 'no-store')
  try {
    return { role: await getOperatorSession(event) ?? 'guest' }
  } catch (error) {
    if (error instanceof HTTPError) {
      if (error.status === 401) return { role: 'guest' }
      if (error.status === 409) return { role: 'conflict' }
    }
    throw error
  }
})
