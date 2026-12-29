import { H3Event } from 'h3'
import { afterEach, expect, test, vi } from 'vitest'
import { logger } from '../utils/logger'

// 共通のOrigin検証（require-admin）を本物のまま通すため、ロガーだけ差し替える。
vi.mock('../utils/logger', () => ({ logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import cohostLoginHandler from '../routes/api/cohost/login.post'
import enterHandler from '../routes/api/venue/enter.post'

afterEach(() => { vi.clearAllMocks() })

const requestId = '11111111-1111-4111-8111-111111111111'
const trusted = new Set(['https://example.test'])

function event(path: string, headers: Record<string, string>, body: unknown) {
  const request = new H3Event(new Request('https://example.test' + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  }))
  // Origin検証は auth の確認後にのみ行われるため、最小の認証済み文脈だけを与える。
  request.context.auth = {} as never
  request.context.venue = { coHosts: { version: () => 1 } } as never
  request.context.trustedOrigins = trusted
  request.context.requestId = requestId
  return request
}

test.each([
  [cohostLoginHandler, '/api/cohost/login', 'cohost.login', { pin: 'x' }],
  [enterHandler, '/api/venue/enter', 'venue.enter', {}],
])('共通Origin検証の拒否を既存403のまま一度だけ記録する', async (handler, path, operation, body) => {
  const info = vi.mocked(logger.info)
  const untrusted = event(path, { origin: 'https://evil.test' }, body)
  await expect(handler(untrusted)).rejects.toMatchObject({ status: 403 })
  expect(info).toHaveBeenCalledExactlyOnceWith({ event: 'origin.rejected', operation, requestId, reason: 'untrusted', transport: 'http' })
  info.mockClear()
  const missing = event(path, {}, body)
  await expect(handler(missing)).rejects.toMatchObject({ status: 403 })
  expect(info).toHaveBeenCalledExactlyOnceWith({ event: 'origin.rejected', operation, requestId, reason: 'missing', transport: 'http' })
})
