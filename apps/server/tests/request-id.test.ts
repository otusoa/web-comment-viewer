import { randomUUID } from 'node:crypto'
import { H3Event } from 'h3'
import { beforeEach, expect, test, vi } from 'vitest'
import { initializeRequestId } from '../utils/request-id'
import { auditOperation, writeOperatorAudit } from '../utils/operator-audit'
import { logger } from '../utils/logger'
import { projectLog } from '../utils/log-policy'

vi.mock('node:crypto', async original => {
  const crypto = await original<typeof import('node:crypto')>()
  return { ...crypto, randomUUID: vi.fn(crypto.randomUUID) }
})
vi.mock('../utils/logger', () => ({ logger: { info: vi.fn() } }))
beforeEach(() => vi.clearAllMocks())
const clientId = '55555555-5555-4555-8555-555555555555'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function request() {
  return new H3Event(new Request('http://localhost/api/admin/operators', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-request-id': clientId, 'request-id': clientId },
    body: JSON.stringify({ action: 'list', requestId: clientId }),
  }))
}

test('同じリクエストにはUUIDを一度だけ生成し、ヘッダーやbodyのIDを採用しない', async () => {
  const event = request()
  initializeRequestId(event)
  const id = event.context.requestId
  expect(id).toMatch(uuid)
  expect(id).not.toBe(clientId)
  initializeRequestId(event)
  expect(event.context.requestId).toBe(id)
  expect(randomUUID).toHaveBeenCalledTimes(1)
  expect(event.req.bodyUsed).toBe(false)
  expect(await event.req.json()).toMatchObject({ requestId: clientId })
})

test('並行HTTPリクエストは異なるIDを持ち、awaitの前後と複数監査経路で共有する', async () => {
  const events = Array.from({ length: 16 }, request)
  await Promise.all(events.map(async event => {
    initializeRequestId(event)
    writeOperatorAudit(event, 'authz.access.denied', 'operator.list', { reason: 'insufficient_permission', transport: 'http' })
    await auditOperation(event, 'operator.list', async () => { await Promise.resolve() })
  }))
  const ids = events.map(event => event.context.requestId)
  expect(new Set(ids).size).toBe(events.length)
  expect(randomUUID).toHaveBeenCalledTimes(events.length)
  const records = vi.mocked(logger.info).mock.calls.map(([record]) => projectLog(record))
  for (const id of ids) {
    expect(id).toMatch(uuid)
    expect(records.filter(record => record.requestId === id).map(record => record.event)).toEqual(['authz.access.denied', 'admin.action.completed'])
  }
})

test.each([null, false, 1, {}, [], 'client-value', clientId + '\n'])('不正なrequestIdを投影しない（%j）', requestId => {
  expect(projectLog({ event: 'admin.action.completed', operation: 'operator.list', requestId })).not.toHaveProperty('requestId')
})

test.each(['nitro.start', 'nitro.close', 'admin.created', 'admin.sync.failed', 'venue.cleanup.failed', 'otlp.shutdown.complete', 'auth.login.succeeded', 'auth.backend.failed'])('%sにはrequestIdを付けない', event => {
  expect(projectLog({ event, requestId: clientId })).not.toHaveProperty('requestId')
})

test('UUID生成失敗でHTTP処理を停止せず、クライアントIDで補完しない', () => {
  vi.mocked(randomUUID).mockImplementationOnce(() => { throw Error('private-random-error') })
  const event = request()
  expect(() => initializeRequestId(event)).not.toThrow()
  expect(event.context.requestId).toBeUndefined()
})
