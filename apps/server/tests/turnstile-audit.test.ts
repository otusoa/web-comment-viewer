import { H3Event } from 'h3'
import { afterEach, expect, test, vi } from 'vitest'
import { logger } from '../utils/logger'

vi.mock('../utils/logger', () => ({ logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { verifyTurnstile } from '../utils/turnstile'

afterEach(() => {
  delete process.env.TURNSTILE_ENABLED
  delete process.env.TURNSTILE_SITE_KEY
  delete process.env.TURNSTILE_SECRET_KEY
  vi.restoreAllMocks()
})

test('cohost_loginの検証拒否をoperation付きで一度だけ記録し秘密鍵を出さない', async () => {
  process.env.TURNSTILE_ENABLED = 'true'
  process.env.TURNSTILE_SITE_KEY = 'a'.repeat(32)
  const secret = 'b'.repeat(32)
  process.env.TURNSTILE_SECRET_KEY = secret
  const requestId = '11111111-1111-4111-8111-111111111111'
  const event = new H3Event(new Request('https://example.test/api/cohost/login', {
    method: 'POST',
    headers: { origin: 'https://example.test', 'x-turnstile-token': 't'.repeat(8) },
  }))
  event.context.trustedOrigins = new Set(['https://example.test'])
  event.context.requestId = requestId
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ success: false }), { status: 200 }))
  await expect(verifyTurnstile(event, 'cohost_login')).rejects.toMatchObject({ status: 403 })
  expect(fetchMock).toHaveBeenCalledOnce()
  expect(logger.info).toHaveBeenCalledExactlyOnceWith({
    event: 'turnstile.verification.rejected', operation: 'cohost.login', requestId, reason: 'verification_rejected', transport: 'http',
  })
  expect(JSON.stringify(vi.mocked(logger.info).mock.calls)).not.toContain(secret)
})
