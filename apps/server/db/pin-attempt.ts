import { createHash, timingSafeEqual } from 'node:crypto'
import { eq } from 'drizzle-orm'
import type { openDatabase } from './index'
import { pinAttempt } from './schema'

const maxFailures = 5
const blockMs = 5 * 60 * 1000

export function verifyPin(
  db: ReturnType<typeof openDatabase>,
  key: string | string[],
  input: string | undefined,
  reveal: () => string | null,
) {
  const purpose = Array.isArray(key) ? 'cohost' : 'entry'
  const hashes = (Array.isArray(key) ? key : [key]).map(value =>
    createHash('sha256').update(value).digest('hex'))
  return db.transaction(tx => {
    const now = Date.now()
    const attempts = hashes.map(browserIdHash => {
      const match = eq(pinAttempt.browserIdHash, browserIdHash)
      return { browserIdHash, match, previous: tx.select().from(pinAttempt).where(match).get() }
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
    let remaining = maxFailures
    for (const { previous, browserIdHash } of attempts) {
      const failures = previous && !previous.blockedUntil ? previous.failures + 1 : 1
      const blockedUntil = failures >= maxFailures ? new Date(now + blockMs) : null
      const values = { failures, blockedUntil, updatedAt: new Date(now) }
      tx.insert(pinAttempt).values({ browserIdHash, purpose, ...values })
        .onConflictDoUpdate({ target: pinAttempt.browserIdHash, set: values }).run()
      remaining = Math.min(remaining, maxFailures - failures)
    }
    if (!remaining) return { code: 'PIN_BLOCKED', retryAfter: blockMs / 1000 } as const
    return { code: 'PIN_INVALID', remaining } as const
  })
}
