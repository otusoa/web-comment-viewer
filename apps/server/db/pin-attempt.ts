import { createHash, timingSafeEqual } from 'node:crypto'
import { eq } from 'drizzle-orm'
import type { openDatabase } from './index'
import { pinAttempt } from './schema'

const browserLimit = 5
const coHostIpLimit = 50
export type CoHostKeys = { ip: string; browser: string }
const blockMs = 5 * 60 * 1000

export function verifyPin(
  db: ReturnType<typeof openDatabase>,
  key: string | CoHostKeys,
  input: string | undefined,
  reveal: () => string | null,
) {
  const purpose = typeof key === 'string' ? 'entry' : 'cohost'
  const limits = typeof key === 'string'
    ? [{ value: key, limit: browserLimit }]
    : [
        { value: 'cohost:ip:' + key.ip, limit: coHostIpLimit },
        { value: 'cohost:browser:' + key.browser, limit: browserLimit },
      ]
  return db.transaction(tx => {
    const now = Date.now()
    const attempts = limits.map(({ value, limit }) => {
      const browserIdHash = createHash('sha256').update(value).digest('hex')
      const match = eq(pinAttempt.browserIdHash, browserIdHash)
      return { browserIdHash, limit, match, previous: tx.select().from(pinAttempt).where(match).get() }
    })
    const until = Math.max(...attempts.map(a => a.previous?.blockedUntil?.getTime() ?? 0))
    if (until > now) {
      return { code: 'PIN_BLOCKED', retryAfter: Math.ceil((until - now) / 1000) } as const
    }

    // 初回表示や再読み込みでは失敗回数を増やさず、制限中なら残り時間を返す。
    if (input === undefined) return { code: 'PIN_REQUIRED' } as const

    const expected = reveal()
    if (expected && Buffer.byteLength(input) === expected.length && timingSafeEqual(Buffer.from(input), Buffer.from(expected))) {
      for (const { previous, match } of attempts) if (previous) tx.delete(pinAttempt).where(match).run()
      return { code: 'OK' } as const
    }

    // 制限解除後は最初の失敗から数え直す。
    let remaining = browserLimit
    for (const { previous, browserIdHash, limit } of attempts) {
      const failures = previous && !previous.blockedUntil ? previous.failures + 1 : 1
      const blockedUntil = failures >= limit ? new Date(now + blockMs) : null
      const values = { failures, blockedUntil, updatedAt: new Date(now) }
      tx.insert(pinAttempt).values({ browserIdHash, purpose, ...values })
        .onConflictDoUpdate({ target: pinAttempt.browserIdHash, set: values }).run()
      remaining = Math.min(remaining, limit - failures)
    }
    if (!remaining) return { code: 'PIN_BLOCKED', retryAfter: blockMs / 1000 } as const
    return { code: 'PIN_INVALID', remaining } as const
  })
}
