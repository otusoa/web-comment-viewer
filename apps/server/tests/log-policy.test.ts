import { expect, test } from 'vitest'
import { logLevel, projectLog, rejectionLevels } from '../utils/log-policy.ts'

const id = '12345678-1234-4234-8234-123456789abc'
const other = '87654321-4321-4321-8321-cba987654321'
const a = { actorId: 'admin', actorRole: 'admin' }
const r = { requestId: id }
const fixtures: [string, Record<string, unknown>][] = [
  ...['nitro.start', 'nitro.close', 'admin.sync.failed', 'admin.username.conflict', 'admin.created', 'admin.password.updated', 'admin.profile.updated', 'venue.cleanup.failed', 'ws.terminate_failed', 'ws.force_closed', 'otlp.shutdown.failed', 'otlp.shutdown.timeout'].map(event => [event, {}] as [string, Record<string, unknown>]),
  ['venue.created', { isOpen: true, pinEnabled: false }],
  ['venue.restored', { isOpen: true, pinEnabled: false }],
  ['venue.updated', { ...a, ...r, isOpen: true, pinEnabled: false, regenerate: true, revoke: false, commentsPaused: false }],
  ['cohost.changed', { ...a, ...r, hours: 24 }],
  ['cohost.login', { actorRole: 'cohost', ...r }], ['cohost.logout', { actorRole: 'cohost', ...r }],
  ['cohost.expired', { channel: 'cohost', reason: 'cohost_expired', transport: 'websocket' }],
  ['comments.acceptance_updated', { ...a, ...r, commentsPaused: true, changed: false }],
  ['comments.cleared', { ...a, ...r }], ['player.kicked', { ...a, ...r, reconnecting: true }],
  ['ws.accepted', { channel: 'presenter', ...r }], ['ws.closed', { channel: 'operator' }],
  ['ws.notice_failed', { channel: 'participant' }],
  ['ws.connection.rejected', { channel: 'presenter', operation: 'connection.join', reason: 'invalid_message', transport: 'websocket', ...r }],
  ['ws.authorization.revoked', { channel: 'admin', reason: 'session_revoked', transport: 'websocket' }],
  ['auth.login.succeeded', { ...a, operation: 'login' }],
  ['auth.logout.succeeded', { ...a, ...r, operation: 'logout' }],
  ['auth.login.rejected', { operation: 'login', reason: 'invalid_credential', transport: 'http', ...r }],
  ['auth.backend.failed', { reason: 'session_read_failed' }],
  ['authz.access.denied', { ...a, ...r, operation: 'venue.update', reason: 'insufficient_permission', transport: 'http' }],
  ['session.revoked', { ...a, ...r, targetUserId: other, operation: 'session.revoke', scope: 'single' }],
  ['session.revoke.failed', { ...a, ...r, targetUserId: other, operation: 'session.revoke_all', reason: 'operation_failed' }],
  ['admin.action.completed', { ...a, ...r, targetUserId: other, operation: 'operator.suspend' }],
  ['admin.action.rejected', { ...a, ...r, targetUserId: other, operation: 'operator.delete', reason: 'conflict' }],
  ['admin.action.failed', { ...a, ...r, targetUserId: other, operation: 'password_reset.issue', reason: 'operation_failed' }],
  ['rate_limit.blocked', { operation: 'comments.post', transport: 'http', ...r }],
  ['origin.rejected', { operation: 'connection.join', reason: 'untrusted', transport: 'websocket', ...r }],
  ['turnstile.verification.rejected', { operation: 'login', reason: 'verification_rejected', transport: 'http', ...r }],
  ['turnstile.unavailable', { operation: 'login', reason: 'service_unavailable', ...r }],
  ['otlp.shutdown.complete', { durationMs: 0.5 }],
]

test.each(fixtures)('%sの許可属性だけを出力し他イベントの属性を混入させない', (event, fields) => {
  const projected = projectLog({ event, ...fields })
  expect(projected).toEqual({ event, ...fields, msg: expect.any(String) })
  expect(logLevel(event)).toBeDefined()
  const permitted = new Set(Object.keys(fields))
  for (const [, foreign] of fixtures) {
    for (const [key, value] of Object.entries(foreign)) {
      if (permitted.has(key)) continue
      expect(projectLog({ event, ...fields, [key]: value })[key]).toBeUndefined()
    }
  }
  for (const key of Object.keys(fields)) {
    for (const invalid of [null, {}, [], Symbol('secret'), () => 'secret', 'unknown-secret\n', -1, Infinity]) {
      expect(projectLog({ event, ...fields, [key]: invalid })[key]).toBeUndefined()
    }
  }
  expect(projectLog({ event, ...fields, password: 'secret', err: new Error('secret'), role: 'admin', msg: 'secret', unknown: 'secret' })).toEqual(projected)
})

test('固定値・数値範囲・ID形式と属性間の制約を検証する', () => {
  for (const hours of [-1, 0.1, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1, '24', 'untilClose', null]) {
    expect(projectLog({ event: 'cohost.changed', hours })).not.toHaveProperty('hours')
  }
  for (const hours of [0, 1, 6, 12, 24, Number.MAX_SAFE_INTEGER]) expect(projectLog({ event: 'cohost.changed', hours }).hours).toBe(hours)
  for (const durationMs of [-1, Infinity, NaN, '1']) expect(projectLog({ event: 'otlp.shutdown.complete', durationMs })).not.toHaveProperty('durationMs')
  for (const actorId of ['admin', id]) expect(projectLog({ event: 'venue.updated', actorId }).actorId).toBe(actorId)
  for (const actorId of ['cohost', 'secret\nvalue', 'admin\n', id + '\n', 123]) expect(projectLog({ event: 'venue.updated', actorId })).not.toHaveProperty('actorId')
  expect(projectLog({ event: 'venue.updated', actorRole: 'cohost', actorId: id })).toMatchObject({ actorRole: 'cohost' })
  expect(projectLog({ event: 'venue.updated', actorRole: 'cohost', actorId: id })).not.toHaveProperty('actorId')
  expect(projectLog({ event: 'session.revoked', operation: 'session.revoke', scope: 'all' })).not.toHaveProperty('scope')
  expect(projectLog({ event: 'admin.action.completed', operation: 'invitation.issue', targetUserId: id })).not.toHaveProperty('targetUserId')
  expect(projectLog({ event: 'session.revoked', actorId: id, targetUserId: id })).not.toHaveProperty('targetUserId')
  for (const operation of ['/api/login', 'POST', 'connection.rejected', 'origin.check']) expect(projectLog({ event: 'origin.rejected', operation })).not.toHaveProperty('operation')
  expect(projectLog({ event: 'ws.accepted', channel: 'public' })).not.toHaveProperty('channel')
  expect(projectLog({ event: 'auth.login.rejected', reason: 'untrusted', transport: 'websocket' })).toEqual({ event: 'auth.login.rejected', msg: expect.any(String) })
})

test.each(Object.keys(rejectionLevels))('%sの通常・Overflow集約の属性を限定する', event => {
  const fields = fixtures.find(([name]) => name === event)![1]
  const input = { event, ...fields, aggregated: true, count: 3, windowSeconds: 60 }
  const result = projectLog(input)
  expect(result).toMatchObject({ event, aggregated: true, count: 3, windowSeconds: 60 })
  for (const key of ['actorId', 'actorRole', 'targetUserId', 'requestId', 'channel']) expect(result).not.toHaveProperty(key)
  expect(projectLog({ ...input, overflow: true })).toEqual({ event, msg: expect.any(String), aggregated: true, overflow: true, count: 3, windowSeconds: 60 })
  for (const count of [0, -1, 1.1, Infinity, Number.MAX_SAFE_INTEGER + 1, '3']) expect(projectLog({ ...input, count })).not.toHaveProperty('count')
  expect(projectLog({ ...input, windowSeconds: 59 })).not.toHaveProperty('windowSeconds')
  expect(projectLog({ ...input, overflow: false })).not.toHaveProperty('overflow')
  expect(projectLog({ ...input, aggregated: false })).not.toHaveProperty('aggregated')
})

test('未知入力・例外・アクセサー・継承属性に秘密があっても取り出さない', () => {
  const fallback = { event: 'log.unclassified', msg: '未登録のログイベント' }
  for (const input of [null, undefined, 'secret', { event: 'secret\nvalue' }, Object.create({ event: 'nitro.start' }), new Proxy({}, { getOwnPropertyDescriptor() { throw Error('secret') } })]) expect(projectLog(input)).toEqual(fallback)
  const getter = { event: 'venue.updated', get isOpen() { throw Error('secret') } }
  expect(projectLog(getter)).toEqual({ event: 'venue.updated', msg: expect.any(String) })
  expect(projectLog({ event: 'nitro.start', aggregated: true, count: 1, overflow: true, windowSeconds: 60 })).toEqual({ event: 'nitro.start', msg: expect.any(String) })
})
