import { H3Event, HTTPError } from 'h3'
import { afterEach, expect, test, vi } from 'vitest'
import { logger } from '../utils/logger'

vi.mock('../utils/logger', () => ({ logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../utils/socket-channels', () => ({ broadcastComment: vi.fn() }))
vi.mock('../utils/comment-store', () => ({ addComment: vi.fn(() => ({ id: 'c1' })) }))
vi.mock('../utils/comment-rate-limit', () => ({
  enforceCommentRateLimit: vi.fn(),
  getRateLimitKey: vi.fn(() => 'key'),
  getClientIp: vi.fn(() => '127.0.0.1'),
}))
vi.mock('../utils/venue-cookie', () => ({
  requireVenueSession: vi.fn(() => ({ id: 's1', commentsPaused: false })),
  getVenueSession: vi.fn(() => undefined),
  issueVenueCookie: vi.fn(),
}))
vi.mock('../utils/turnstile', () => ({ verifyTurnstile: vi.fn(async () => {}) }))
vi.mock('../utils/require-admin', () => ({
  getOperatorSession: vi.fn(async () => undefined),
  getCoHost: vi.fn(() => undefined),
  coHostCookie: 'cp_lt_cohost',
}))
vi.mock('../utils/presenter-slot', () => ({ cancelReservation: vi.fn() }))
vi.mock('../utils/operator-login', () => ({ prepareLogin: vi.fn(), runLogin: vi.fn(async (_event: unknown, login: () => unknown) => login()) }))
vi.mock('../db/venue-session', () => ({ newToken: vi.fn(() => 'x'.repeat(43)), tokenHash: vi.fn(() => 'hash') }))

import commentsHandler from '../routes/api/comments.post'
import enterHandler from '../routes/api/venue/enter.post'
import cohostLoginHandler from '../routes/api/cohost/login.post'
import cohostLogoutHandler from '../routes/api/cohost/logout.post'
import leaveHandler from '../routes/api/venue/presenter/leave.post'
import prepareHandler from '../routes/api/operator/prepare.post'
import { enforceCommentRateLimit } from '../utils/comment-rate-limit'
import { cancelReservation } from '../utils/presenter-slot'

afterEach(() => { vi.clearAllMocks() })

const requestId = '11111111-1111-4111-8111-111111111111'
const trusted = new Set(['https://example.test'])

function event(path: string, headers: Record<string, string> = {}, body?: unknown) {
  const request = new H3Event(new Request('https://example.test' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }))
  request.context.trustedOrigins = trusted
  request.context.requestId = requestId
  return request
}

// 同期ハンドラの例外も Promise 化して rejects/resolves で扱えるようにする。
function invoke(handler: (...args: never[]) => unknown, request: H3Event) {
  return Promise.resolve().then(() => (handler as (event: H3Event) => unknown)(request))
}

test('comments.postのOrigin拒否とレート制限を拒否確定地点で一度だけ記録する', async () => {
  const info = vi.mocked(logger.info)
  // Originが信用できない場合は投稿前の既存403を維持し、記録も1回だけ。
  await expect(commentsHandler(event('/api/comments', { origin: 'https://evil.test' }, { text: 'hi' }))).rejects.toMatchObject({ status: 403 })
  expect(info).toHaveBeenCalledExactlyOnceWith({ event: 'origin.rejected', operation: 'comments.post', requestId, reason: 'untrusted', transport: 'http' })
  info.mockClear()
  // Originなしは既存どおり拒否せず、記録しない。
  const { broadcastComment } = await import('../utils/socket-channels')
  await commentsHandler(event('/api/comments', {}, { text: 'hi' }))
  expect(info).not.toHaveBeenCalled()
  expect(broadcastComment).toHaveBeenCalledOnce()
  info.mockClear()
  // 429だけを記録し、既存の例外と応答はそのまま流す。
  vi.mocked(enforceCommentRateLimit).mockImplementationOnce(() => { throw new HTTPError({ status: 429 }) })
  await expect(commentsHandler(event('/api/comments', { origin: 'https://example.test' }, { text: 'hi' }))).rejects.toMatchObject({ status: 429 })
  expect(info).toHaveBeenCalledExactlyOnceWith({ event: 'rate_limit.blocked', operation: 'comments.post', requestId, transport: 'http' })
  // 429以外の例外は記録しない。
  info.mockClear()
  vi.mocked(enforceCommentRateLimit).mockImplementationOnce(() => { throw new HTTPError({ status: 500 }) })
  await expect(commentsHandler(event('/api/comments', { origin: 'https://example.test' }, { text: 'hi' }))).rejects.toMatchObject({ status: 500 })
  expect(info).not.toHaveBeenCalled()
})

test('venue.enterのPIN試行制限適用を一度だけ記録し応答を変えない', async () => {
  const info = vi.mocked(logger.info)
  const request = event('/api/venue/enter', { origin: 'https://example.test' }, { pin: '123456' })
  request.context.venue = {
    settings: () => ({ isOpen: true, pinEnabled: true, revision: 1 }),
    verifyPin: () => ({ code: 'PIN_BLOCKED', retryAfter: 30 }),
  } as never
  await expect(enterHandler(request)).resolves.toMatchObject({ code: 'PIN_BLOCKED' })
  expect(request.res.status).toBe(429)
  expect(info).toHaveBeenCalledExactlyOnceWith({ event: 'rate_limit.blocked', operation: 'venue.enter', requestId, transport: 'http' })
  // PIN不一致など制限以外の拒否は確定契約にイベントがないため記録しない。
  info.mockClear()
  const retry = event('/api/venue/enter', { origin: 'https://example.test' }, { pin: '123456' })
  retry.context.venue = {
    settings: () => ({ isOpen: true, pinEnabled: true, revision: 1 }),
    verifyPin: () => ({ code: 'PIN_INVALID' }),
  } as never
  await expect(enterHandler(retry)).resolves.toMatchObject({ code: 'PIN_INVALID' })
  expect(info).not.toHaveBeenCalled()
})

test('cohost.loginのPIN試行制限適用を一度だけ記録し応答を変えない', async () => {
  const info = vi.mocked(logger.info)
  const request = event('/api/cohost/login', { origin: 'https://example.test' }, { pin: 'AABBCCDDEEFG' })
  request.context.venue = {
    coHosts: {
      version: () => 1,
      login: () => ({ code: 'PIN_BLOCKED', retryAfter: 60 }),
    },
  } as never
  const result = await cohostLoginHandler(request)
  expect(result).toMatchObject({ code: 'PIN_BLOCKED' })
  expect(request.res.status).toBe(429)
  expect(info).toHaveBeenCalledExactlyOnceWith({ event: 'rate_limit.blocked', operation: 'cohost.login', requestId, transport: 'http' })
  // PIN不一致は資格情報拒否として一度だけ記録し、actorIdもPIN入力値も出さない。
  info.mockClear()
  const invalid = event('/api/cohost/login', { origin: 'https://example.test' }, { pin: 'WRONGPINAAA1' })
  invalid.context.venue = { coHosts: { version: () => 1, login: () => ({ code: 'PIN_INVALID' }) } } as never
  await expect(cohostLoginHandler(invalid)).rejects.toMatchObject({ status: 401 })
  expect(info).toHaveBeenCalledExactlyOnceWith({ event: 'auth.login.rejected', operation: 'cohost.login', requestId, reason: 'invalid_credential', transport: 'http' })
  expect(JSON.stringify(info.mock.calls)).not.toContain('WRONGPINAAA1')
  // PIN未入力は資格情報拒否ではないため記録しない。
  info.mockClear()
  const empty = event('/api/cohost/login', { origin: 'https://example.test' }, { pin: '123' })
  empty.context.venue = { coHosts: { version: () => 1, login: () => ({ code: 'PIN_REQUIRED' }) } } as never
  await expect(cohostLoginHandler(empty)).rejects.toMatchObject({ status: 401 })
  expect(info).not.toHaveBeenCalled()
})

test.each([
  [cohostLogoutHandler, '/api/cohost/logout', 'cohost.logout', undefined],
  [leaveHandler, '/api/venue/presenter/leave', undefined, { token: 'x'.repeat(43) }],
  [prepareHandler, '/api/operator/prepare', undefined, undefined],
])('Origin拒否を既存403のまま理由付きで一度だけ記録する', async (handler, path, operation, body) => {
  const info = vi.mocked(logger.info)
  const untrusted = event(path, { origin: 'https://evil.test' })
  await expect(invoke(handler, untrusted)).rejects.toMatchObject({ status: 403 })
  expect(info).toHaveBeenCalledExactlyOnceWith({ event: 'origin.rejected', operation, requestId, reason: 'untrusted', transport: 'http' })
  info.mockClear()
  const missing = event(path)
  await expect(invoke(handler, missing)).rejects.toMatchObject({ status: 403 })
  expect(info).toHaveBeenCalledExactlyOnceWith({ event: 'origin.rejected', operation, requestId, reason: 'missing', transport: 'http' })
  info.mockClear()
  // 信用できるOriginでは既存処理だけを進め、拒否を記録しない。
  const allowed = event(path, { origin: 'https://example.test' }, body)
  await expect(invoke(handler, allowed)).resolves.toBeDefined()
  expect(info).not.toHaveBeenCalled()
})

test('presenter/leaveはOrigin拒否時に予約取消へ進まない', async () => {
  await expect(leaveHandler(event('/api/venue/presenter/leave', { origin: 'https://evil.test' }))).rejects.toMatchObject({ status: 403 })
  expect(cancelReservation).not.toHaveBeenCalled()
})
