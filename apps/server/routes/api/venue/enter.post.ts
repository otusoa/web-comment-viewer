import { randomBytes } from 'node:crypto'
import { getRateLimitKey } from '../../../utils/comment-rate-limit'
import { defineHandler, getCookie, readValidatedBody, setCookie } from 'h3'
import { z } from 'zod'
import type { VenueEntryResult } from 'shared'
import { getOperatorSession } from '../../../utils/require-admin'
import { writeOperatorAudit } from '../../../utils/operator-audit'
import { verifyTurnstile } from '../../../utils/turnstile'
import { getVenueSession, issueVenueCookie } from '../../../utils/venue-cookie'

const entry = z.strictObject({ pin: z.string().regex(/^[0-9]{6}$/).optional() })
const browserCookie = 'cp_lt_browser'

export default defineHandler(async (event): Promise<VenueEntryResult> => {
  const { pin } = await readValidatedBody(event, entry)
  const session = await getOperatorSession(event, 'venue.enter')
  const venue = event.context.venue
  const { isOpen, pinEnabled, revision } = venue.settings()
  const existing = getVenueSession(event)
  if (!isOpen) {
    event.res.status = 403
    return { code: 'VENUE_CLOSED' }
  }
  if (existing) return { code: 'OK' }
  await verifyTurnstile(event, 'room_entry')
  const exempt = session && await getOperatorSession(event, 'venue.enter') === session
  // 外部検証中に開催状態やPINが変わった場合は入場条件を再取得する。
  if (venue.settings().revision !== revision) {
    event.res.status = 409
    return { code: 'ENTRY_CHANGED' }
  }
  if (!pinEnabled || exempt) {
    issueVenueCookie(event, pinEnabled ? session : 'disabled')
    return { code: 'OK' }
  }

  let browserId = getCookie(event, browserCookie)
  if (!browserId || !/^[A-Za-z0-9_-]{43}$/.test(browserId)) {
    browserId = randomBytes(32).toString('base64url')
    setCookie(event, browserCookie, browserId, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.BETTER_AUTH_URL?.startsWith('https:'),
      path: '/api/venue',
    })
  }
  const result = venue.verifyPin(getRateLimitKey(event, browserId), pin)
  if (result.code === 'PIN_BLOCKED') {
    // 既存のPIN試行制限の適用だけを記録し、応答は変えない。
    writeOperatorAudit(event, 'rate_limit.blocked', 'venue.enter', { transport: 'http' })
    event.res.status = 429
    event.res.headers.set('retry-after', String(result.retryAfter))
  } else if (result.code === 'PIN_INVALID' || result.code === 'PIN_REQUIRED') {
    event.res.status = 403
  } else {
    issueVenueCookie(event)
  }
  return result
})
