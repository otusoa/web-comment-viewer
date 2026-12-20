import { defineHandler } from 'h3'
import { turnstileConfig } from '../../utils/turnstile'

export default defineHandler(event => {
  event.res.headers.set('cache-control', 'no-store')
  const config = turnstileConfig()
  return { enabled: !!config, siteKey: config?.siteKey }
})
