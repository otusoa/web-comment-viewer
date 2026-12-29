import { H3Event, HTTPError } from 'h3'
import { afterEach, expect, test, vi } from 'vitest'
import { auditOperation, deniedOperatorAudit } from '../utils/operator-audit'
import pinHandler from '../routes/api/admin/pin.get'
import cohostHandler from '../routes/api/admin/cohost.get'
import { logger } from '../utils/logger'
import { projectLog } from '../utils/log-policy'

vi.mock('../utils/logger', () => ({ logger: { info: vi.fn() } }))
afterEach(() => vi.restoreAllMocks())

function event(path = '/api/admin/operators') {
  const event = new H3Event(new Request('https://example.test' + path, { method: 'POST' }))
  event.context.operator = 'admin'
  event.context.identity = { id: 'admin', name: '秘密の表示名', username: 'secret-user' }
  return event
}

test('操作結果を一度だけ記録し、対象は確認後に設定し戻り値をログへ渡さない', async () => {
  const info = vi.mocked(logger.info).mockClear()
  const result = { path: '/operator/register#token=secret', pin: 'secret' }
  const id = '11111111-1111-4111-8111-111111111111'
  await expect(auditOperation(event(), 'operator.suspend', async target => {
    expect(info).not.toHaveBeenCalled()
    target(id)
    return result
  })).resolves.toBe(result)
  expect(info).toHaveBeenCalledExactlyOnceWith({ event: 'admin.action.completed', operation: 'operator.suspend', actorId: 'admin', actorRole: 'admin', targetUserId: id })
  expect(JSON.stringify(info.mock.calls)).not.toContain('secret')
})

test.each([
  [409, 'conflict'], [404, 'not_found'], [410, 'invalid_credential'], [400, 'invalid_state'], [422, 'invalid_state'], [500, 'operation_failed'],
])('HTTP %sを固定reasonへ変換し、未確認の対象IDや例外を渡さない', async (status, reason) => {
  const info = vi.mocked(logger.info).mockClear()
  const error = new HTTPError({ status: Number(status), message: 'secret-error' })
  await expect(auditOperation(event(), 'operator.delete', async () => { throw error })).rejects.toBe(error)
  expect(info).toHaveBeenCalledExactlyOnceWith({ event: Number(status) >= 500 ? 'admin.action.failed' : 'admin.action.rejected', operation: 'operator.delete', actorId: 'admin', actorRole: 'admin', targetUserId: undefined, reason })
  expect(JSON.stringify(info.mock.calls)).not.toContain('secret-error')
})

test('例外の状態参照が壊れていても、監査によって元の例外を置き換えない', async () => {
  const error = new HTTPError({ status: 500 })
  Object.defineProperty(error, 'status', { get() { throw Error('private-classification-error') } })
  await expect(auditOperation(event(), 'invitation.issue', async () => { throw error })).rejects.toBe(error)
})

test('DB障害を成功にせず、Logger障害でも元の結果と例外を保持する', async () => {
  const info = vi.mocked(logger.info).mockClear().mockImplementation(() => { throw Error('logger-secret') })
  await expect(auditOperation(event(), 'invitation.issue', async () => 'ok')).resolves.toBe('ok')
  const error = Error('database-secret')
  await expect(auditOperation(event(), 'invitation.issue', async () => { throw error })).rejects.toBe(error)
  expect(info.mock.calls.at(-1)![0]).toMatchObject({ event: 'admin.action.failed', reason: 'operation_failed' })
  info.mockReset()
})

test.each([
  ['session.revoke', 'single'], ['session.revoke_all', 'all'], ['session.revoke_others', 'others'],
] as const)('%sは専用eventとscopeを使い二重記録しない', async (operation, scope) => {
  const info = vi.mocked(logger.info).mockClear()
  await auditOperation(event(), operation, async () => undefined)
  expect(info).toHaveBeenCalledExactlyOnceWith({ event: 'session.revoked', operation, scope, actorId: 'admin', actorRole: 'admin', targetUserId: undefined })
  info.mockClear()
  const error = Error('secret')
  await expect(auditOperation(event(), operation, async () => { throw error })).rejects.toBe(error)
  expect(info.mock.calls[0][0]).toMatchObject({ event: 'session.revoke.failed', reason: 'operation_failed' })
})

test('認可や専用障害の所有箇所と重複せず、早期拒否のbodyを読み取らない', async () => {
  const info = vi.mocked(logger.info).mockClear()
  const request = event()
  const body = vi.spyOn(request.req, 'json').mockRejectedValue(Error('body-secret'))
  deniedOperatorAudit(request)
  expect(info).toHaveBeenCalledExactlyOnceWith({ event: 'authz.access.denied', operation: undefined, actorId: 'admin', actorRole: 'admin', reason: 'insufficient_permission', transport: 'http' })
  expect(body).not.toHaveBeenCalled()
  info.mockClear()
  const error = new HTTPError({ status: 403 })
  await expect(auditOperation(request, 'operator.delete', async () => { throw error })).rejects.toBe(error)
  expect(info).not.toHaveBeenCalled()
  deniedOperatorAudit(request, true)
  expect(info.mock.calls[0][0]).toMatchObject({ event: 'origin.rejected', reason: 'missing' })
})

test.each([
  ['GET /api/admin/pin', pinHandler, 'venue.pin.view', (event: H3Event) => { event.context.venue = { reveal: () => ({ pin: '123456', revision: 1 }) } as never }],
  ['GET /api/admin/cohost', cohostHandler, 'cohost.pin.view', (event: H3Event) => { event.context.venue = { coHosts: { reveal: () => ({ pin: 'ABCDEFGHIJKL', revision: 1, expiresAt: null }) } } as never }],
])('%sは機密閲読として一度だけ記録し表示内容を出さない', async (label, handler, operation, setup) => {
  const info = vi.mocked(logger.info).mockClear()
  const [method, path] = label.split(' ')
  const request = new H3Event(new Request('https://example.test' + path, { method }))
  request.context.operator = 'admin'
  request.context.identity = { id: 'admin', name: '管理者', username: 'admin' }
  request.context.requestId = '11111111-1111-4111-8111-111111111111'
  setup(request)
  expect(handler(request)).toHaveProperty('pin')
  expect(info).toHaveBeenCalledExactlyOnceWith({ event: 'admin.action.completed', operation, actorId: 'admin', actorRole: 'admin', requestId: '11111111-1111-4111-8111-111111111111' })
  expect(JSON.stringify(info.mock.calls)).not.toContain('123456')
  expect(JSON.stringify(info.mock.calls)).not.toContain('ABCDEFGHIJKL')
})

test('匿名の招待利用と共同ホストを運営者IDにしない', async () => {
  const info = vi.mocked(logger.info).mockClear()
  const request = new H3Event(new Request('https://example.test/api/operator/link', { method: 'POST' }))
  await auditOperation(request, 'operator.create', async () => undefined)
  expect(projectLog(info.mock.calls[0][0])).toEqual({ event: 'admin.action.completed', operation: 'operator.create', msg: expect.any(String) })
  info.mockClear()
  request.context.operator = 'cohost'
  request.context.identity = { id: 'secret', name: 'secret', username: 'secret' }
  deniedOperatorAudit(request, false, 'operator.list')
  expect(projectLog(info.mock.calls[0][0])).toMatchObject({ actorRole: 'cohost' })
  expect(projectLog(info.mock.calls[0][0])).not.toHaveProperty('actorId')
})
