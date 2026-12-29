import { eq } from 'drizzle-orm'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { H3Event } from 'h3'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { migrateDatabase } from '../db/migrate'
import * as schema from '../db/schema'
import { createAuth } from '../db/auth'
import { createCredentialUser } from '../db/admin'
import { session } from '../db/schema'
import { createVenueService, initializeVenue } from '../db/venue'
import { authAuditLogger, captureLogoutActor, recordLogout } from '../utils/auth-audit'
import { logger } from '../utils/logger'

vi.mock('../utils/logger', () => ({ logger: { info: vi.fn(), debug: vi.fn(), error: vi.fn() } }))
beforeEach(() => {
  vi.stubEnv('BETTER_AUTH_URL', 'http://localhost:3000')
  vi.stubEnv('BETTER_AUTH_SECRET', 'auth-secret-'.repeat(4))
  vi.stubEnv('VENUE_ENCRYPTION_KEY', 'ab'.repeat(32))
  vi.clearAllMocks()
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs() })
const password = 'private-password-123'
const id = '11111111-1111-4111-8111-111111111111'
let client = 0

async function fixture(cleanup: (fn: () => void) => void) {
  const ip = '192.0.2.' + ++client
  const sqlite = new Database(':memory:')
  const db = drizzle(sqlite, { schema })
  cleanup(() => db.$client.close())
  migrateDatabase(sqlite, import.meta.dirname + '/../db/migrations')
  initializeVenue(db)
  const auth = createAuth(db)
  const hash = await (await auth.$context).password.hash(password)
  db.transaction(tx => {
    createCredentialUser(tx, 'admin', '管理者の秘密名', 'Administrator', hash)
    createCredentialUser(tx, id, '運営者の秘密名', 'Operator', hash)
  })
  vi.clearAllMocks()
  const request = (path: string, body: object, cookie = '') => auth.handler(new Request('http://localhost:3000/api/auth/' + path, {
    method: 'POST', headers: { origin: 'http://localhost:3000', 'content-type': 'application/json', cookie, 'cf-connecting-ip': ip }, body: JSON.stringify(body),
  }))
  const login = () => request('sign-in/username', { username: 'Operator', password })
  const event = (cookie: string) => {
    const event = new H3Event(new Request('http://localhost:3000/api/auth/sign-out', {
      method: 'POST', headers: { origin: 'http://localhost:3000', cookie },
    }))
    event.context.db = db
    event.context.auth = Promise.resolve(auth)
    event.context.venue = createVenueService(db)
    event.context.trustedOrigins = new Set(['http://localhost:3000'])
    return event
  }
  return { db, auth, request, login, event }
}

test('実Better Authのusername成功HookでadminとUUID運営者を一度だけ記録する', async t => {
  const { request, auth } = await fixture(t.onTestFinished)
  for (const [username, actorId, actorRole] of [['Administrator', 'admin', 'admin'], ['Operator', id, 'operator']]) {
    vi.mocked(logger.info).mockClear()
    const response = await request('sign-in/username', { username, password })
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.token).toBeTruthy()
    expect(logger.info).toHaveBeenCalledExactlyOnceWith({ event: 'auth.login.succeeded', operation: 'login', actorId, actorRole })
    const cookie = response.headers.getSetCookie()[0].split(';')[0]
    await auth.api.getSession({ headers: new Headers({ cookie }) })
    expect(logger.info).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(vi.mocked(logger.info).mock.calls)).not.toContain(body.token)
    expect(JSON.stringify(vi.mocked(logger.info).mock.calls)).not.toContain(password)
  }
})

test('実認証の既知拒否を固定reasonへ変換し成功やHTTP401補完を重ねない', async t => {
  const { request } = await fixture(t.onTestFinished)
  for (const username of ['Operator', 'MissingUser']) {
    vi.mocked(logger.debug).mockClear()
    const response = await request('sign-in/username', { username, password: 'wrong-secret' })
    expect(response.status).toBe(401)
    expect(logger.debug).toHaveBeenCalledExactlyOnceWith({ event: 'auth.login.rejected', operation: 'login', reason: 'invalid_credential' })
    expect(logger.info).not.toHaveBeenCalled()
  }
})

test('内部Loggerは既知固定文だけを変換し、生message・args・例外を破棄する', () => {
  const secret = 'private-message\nsecret'
  const log = authAuditLogger.log as (level: string, message: string, ...args: unknown[]) => void
  for (const message of ['Username or password not found', 'User not found', 'Password not found', 'Invalid password']) log('warn', message, secret, Error(secret))
  log('error', 'Failed to read session from database', Error(secret))
  log('error', 'Failed to delete session from database', Error(secret))
  log('error', secret, Error(secret))
  expect(logger.debug).toHaveBeenCalledTimes(4)
  expect(logger.error).toHaveBeenCalledTimes(2)
  expect(vi.mocked(logger.error).mock.calls.map(([record]) => record)).toEqual([
    { event: 'auth.backend.failed', reason: 'session_read_failed' },
    { event: 'auth.backend.failed', reason: 'session_delete_failed' },
  ])
  expect(JSON.stringify([vi.mocked(logger.debug).mock.calls, vi.mocked(logger.error).mock.calls])).not.toContain(secret)
})

test('ログアウト前に認証した対象のDB不在を確認した場合だけ成功を記録する', async t => {
  const { login, request, event } = await fixture(t.onTestFinished)
  const response = await login()
  const cookie = response.headers.getSetCookie()[0].split(';')[0]
  const current = event(cookie)
  current.context.requestId = '33333333-3333-4333-8333-333333333333'
  const actor = await captureLogoutActor(current)
  expect(actor).toMatchObject({ actorId: id, actorRole: 'operator' })
  vi.mocked(logger.info).mockClear()
  recordLogout(current, actor, new Response())
  expect(logger.info).not.toHaveBeenCalled()
  const result = await request('sign-out', {}, cookie)
  expect(result.status).toBe(200)
  recordLogout(current, actor, result)
  expect(logger.info).toHaveBeenCalledExactlyOnceWith({ event: 'auth.logout.succeeded', operation: 'logout', actorId: id, actorRole: 'operator', requestId: current.context.requestId })
  expect(JSON.stringify(vi.mocked(logger.info).mock.calls)).not.toContain(actor!.sessionId)
})

test('BAが削除障害でも200を返す場合、セッションが残れば成功にしない', async t => {
  const { db, login, request, event } = await fixture(t.onTestFinished)
  const response = await login()
  const cookie = response.headers.getSetCookie()[0].split(';')[0]
  const current = event(cookie)
  const actor = await captureLogoutActor(current)
  db.$client.exec("CREATE TRIGGER reject_logout BEFORE DELETE ON session BEGIN SELECT RAISE(ABORT, 'private-db-error'); END")
  vi.mocked(logger.info).mockClear()
  const result = await request('sign-out', {}, cookie)
  expect(result.status).toBe(200)
  recordLogout(current, actor, result)
  expect(logger.info).not.toHaveBeenCalled()
  expect(logger.error).toHaveBeenCalledExactlyOnceWith({ event: 'auth.backend.failed', reason: 'session_delete_failed' })
})

test('照会失敗・未認証・失敗応答は成功にせず、並行削除後の不在確認は許容する', async t => {
  const { db, login, event } = await fixture(t.onTestFinished)
  const response = await login()
  const cookie = response.headers.getSetCookie()[0].split(';')[0]
  const current = event(cookie)
  const actor = await captureLogoutActor(current)
  vi.mocked(logger.info).mockClear()
  expect(await captureLogoutActor(event(''))).toBeUndefined()
  recordLogout(current, actor, new Response(null, { status: 500 }))
  const select = vi.spyOn(db, 'select').mockImplementationOnce(() => { throw Error('secret') })
  expect(() => recordLogout(current, actor, new Response())).not.toThrow()
  expect(logger.info).not.toHaveBeenCalled()
  select.mockRestore()
  db.delete(session).where(eq(session.id, actor!.sessionId)).run()
  recordLogout(current, actor, new Response())
  expect(logger.info).toHaveBeenCalledTimes(1)
})

test('Hookと内部Loggerの例外は実ログインの成功・拒否を変更しない', async t => {
  const { login, request } = await fixture(t.onTestFinished)
  vi.mocked(logger.info).mockImplementationOnce(() => { throw Error('secret') })
  expect((await login()).status).toBe(200)
  vi.mocked(logger.debug).mockImplementationOnce(() => { throw Error('secret') })
  expect((await request('sign-in/username', { username: 'Operator', password: 'wrong' })).status).toBe(401)
})
