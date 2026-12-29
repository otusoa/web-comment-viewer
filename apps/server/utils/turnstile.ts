import { randomUUID } from 'node:crypto'
import { HTTPError, type H3Event } from 'h3'
import { writeOperatorAudit } from './operator-audit'

export function turnstileConfig(env = process.env) {
  const enabled = env.TURNSTILE_ENABLED?.trim() || 'false'
  if (enabled === 'false') return null
  const siteKey = env.TURNSTILE_SITE_KEY?.trim()
  const secret = env.TURNSTILE_SECRET_KEY?.trim()
  if (enabled !== 'true' || !siteKey || !secret) {
    throw new Error('Turnstile の有効設定と両方のキーを確認してください')
  }
  const testKey = /^[123]x0{20,}[A-Z]{2}$/
  // Nitro の開発ワーカーでは NODE_ENV が未設定の場合がある。
  const development = import.meta.dev === true
  if (!development && (testKey.test(siteKey) || testKey.test(secret))) {
    throw new Error('本番環境では Turnstile のテストキーを使用できません')
  }
  return { siteKey, secret, testing: development && testKey.test(siteKey) && testKey.test(secret) }
}

export async function verifyTurnstile(event: H3Event, action: 'room_entry' | 'admin_login' | 'cohost_login' | 'capture_test' | 'operator_register' | 'operator_reset') {
  const config = turnstileConfig()
  if (!config) return
  const origin = event.req.headers.get('origin')
  const token = event.req.headers.get('x-turnstile-token')
  const operation = action === 'operator_register' ? 'operator.create' : action === 'operator_reset' ? 'password_reset.complete'
    : action === 'admin_login' ? 'login' : action === 'cohost_login' ? 'cohost.login' : undefined
  const denied = () => {
    if (operation) writeOperatorAudit(event, 'turnstile.verification.rejected', operation, { reason: 'verification_rejected', transport: 'http' })
    return new HTTPError({ status: 403, message: 'Turnstile verification failed' })
  }
  if (!origin || !event.context.trustedOrigins.has(origin) || !token || token.length > 2048) throw denied()
  const hostname = new URL(origin).hostname
  const body = JSON.stringify({ secret: config.secret, response: token, idempotency_key: randomUUID() })
  for (let attempt = 0; attempt < 4; attempt++) {
    let result
    try {
      const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
        signal: AbortSignal.timeout(5000),
      })
      if (response.status >= 500 || response.status === 429) continue
      if (!response.ok) break
      result = await response.json()
    } catch {
      continue
    }
    if (Array.isArray(result?.['error-codes']) && result['error-codes'].includes('internal-error')) continue
    if (result?.success !== true) throw denied()
    // 公式ダミー応答は example.com 固定で action が省略される。
    if (config.testing && result.metadata?.result_with_testing_key === true &&
      result.hostname === 'example.com' && !result.action) return
    if (result.action !== action || result.hostname !== hostname) throw denied()
    return
  }
  if (operation) writeOperatorAudit(event, 'turnstile.unavailable', operation, { reason: 'service_unavailable' })
  throw new HTTPError({ status: 503, message: 'Turnstile unavailable' })
}
