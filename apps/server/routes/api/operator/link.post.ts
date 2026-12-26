import { defineHandler, HTTPError, readBody } from 'h3'
import { z } from 'zod'
import { nameRule, passwordRule, usernameRule } from '../../../db/admin'
import { consume, validLink } from '../../../db/operator-links'
import { tokenHash } from '../../../db/venue-session'
import { getClientIp } from '../../../utils/comment-rate-limit'
import { getOperatorSession } from '../../../utils/require-admin'
import { verifyTurnstile } from '../../../utils/turnstile'
import { disconnectSessions } from '../../../utils/socket-channels'

const attempts = new Map<string, { until: number; count: number }>()
function limit(key: string, max: number) {
  const now = Date.now()
  for (const [id, item] of attempts) {
    if (item.until > now) break
    attempts.delete(id)
  }
  const item = attempts.get(key) ?? { until: now + 300000, count: 0 }
  attempts.set(key, item)
  if (++item.count > max) throw new HTTPError({ status: 429 })
}

const link = z.object({ kind: z.enum(['register', 'reset']), token: z.string().regex(/^[\w-]{43}$/), check: z.boolean() })
const registration = z.object({ username: usernameRule, name: nameRule })

export default defineHandler(async event => {
  if (await getOperatorSession(event)) throw new HTTPError({ status: 409 })
  const body = await readBody<Record<string, unknown>>(event)
  const parsed = link.safeParse(body)
  const check = body?.check === true
  limit(check + ':ip:' + getClientIp(event), check ? 60 : 30)
  if (!body || !parsed.success) throw new HTTPError({ status: 410 })
  const { kind, token } = parsed.data
  const hash = tokenHash(token)
  const { db } = event.context
  limit(check + ':link:' + hash, check ? 10 : 5)
  if (!validLink(db, kind, hash)) throw new HTTPError({ status: 410 })
  if (check) return { ok: true }
  const profile = kind === 'register' ? registration.safeParse(body) : undefined
  const input = passwordRule.safeParse(body.password)
  if (profile?.success === false || !input.success || body.password !== body.confirm)
    throw new HTTPError({ status: 400 })
  await verifyTurnstile(event, kind === 'register' ? 'operator_register' : 'operator_reset')
  const auth = (await event.context.auth)!
  const password = await (await auth.$context).password.hash(input.data)
  const id = consume(db, hash, password, profile?.data)
  if (id) disconnectSessions(id, { type: 'all' })
  return { ok: true }
})
