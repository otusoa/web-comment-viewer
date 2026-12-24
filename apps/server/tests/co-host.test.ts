import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { expect, test, vi } from 'vitest'
import { cleanupVenueRecords } from '../db/cleanup'
import { createVenueService } from '../db/venue'
import { createPinCipher } from '../utils/venue-pin'
import * as schema from '../db/schema'
import type { Peer } from 'crossws'
import { attach, detach } from '../utils/socket-channels'

test('有効期限に達した共同ホスト接続だけを切断する', ({ onTestFinished }) => {
  vi.useFakeTimers()
  const host = { id: 'host', close: vi.fn() } as unknown as Peer
  const admin = { id: 'admin', close: vi.fn() } as unknown as Peer
  onTestFinished(() => {
    detach('cohost', host)
    detach('admin', admin)
    vi.useRealTimers()
  })
  attach('cohost', host, { hostId: 'test', expiresAt: Date.now() + 1000 })
  attach('admin', admin, { expiresAt: Date.now() + 2000 })
  vi.advanceTimersByTime(999)
  expect(host.close).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(host.close).toHaveBeenCalledWith(4003)
  expect(admin.close).not.toHaveBeenCalled()
})

test('旧DBを移行し、復元後も共同ホストの期限・試行制限と入場用PINを維持する', ({ onTestFinished }) => {
  vi.stubEnv('VENUE_ENCRYPTION_KEY', 'ab'.repeat(32))
  vi.useFakeTimers({ toFake: ['Date'] })
  const sqlite = new Database(':memory:')
  onTestFinished(() => {
    sqlite.close()
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })
  const options = { migrationsFolder: import.meta.dirname + '/../db/migrations' }
  const [initial] = readMigrationFiles(options)
  for (const sql of initial.sql) sqlite.exec(sql)
  sqlite.exec('CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)')
  sqlite.prepare('INSERT INTO __drizzle_migrations(hash, created_at) VALUES (?, ?)').run(initial.hash, initial.folderMillis)
  const encrypted = createPinCipher().issue()
  sqlite.prepare('INSERT INTO venue(id, isOpen, openedAt, encryptedPin) VALUES (?, 1, ?, ?)').run('1', Date.now(), encrypted)
  sqlite.exec("INSERT INTO pinAttempt(browserIdHash, failures) VALUES ('legacy', 2)")
  const db = drizzle(sqlite, { schema })
  migrate(db, options)
  const service = createVenueService(db)
  expect(service.reveal().pin).toBe(createPinCipher().reveal(encrypted))
  expect(db.select().from(schema.pinAttempt).get()?.purpose).toBe('entry')
  const hosts = service.coHosts
  const { pin, expiresAt } = hosts.change(0, 12)
  if (!pin || !expiresAt) throw new Error('発行失敗')
  const keys = { ip: 'ip', browser: 'browser' }
  expect(() => hosts.login(keys, pin, 0)).toThrow()
  const session = hosts.login(keys, pin, 1)
  if (session.code !== 'OK') throw new Error('ログイン失敗')
  for (let i = 0; i < 5; i++) hosts.login({ ...keys, ip: 'ip' + i }, '', 1)
  vi.setSystemTime(Date.now() + 1000)
  const restored = createVenueService(db).coHosts
  expect(restored.login({ ...keys, ip: 'new' }, pin, 1).code).toBe('PIN_BLOCKED')
  expect(restored.login({ ip: 'ip4', browser: 'other' }, pin, 1).code).toBe('OK')

  const shared = { ip: 'shared', browser: 'fresh' }
  for (let i = 1; i <= 50; i++) {
    const result = restored.login({ ...shared, browser: String(i) }, '', 1)
    expect(result.code).toBe(i === 50 ? 'PIN_BLOCKED' : 'PIN_INVALID')
  }
  expect(restored.login(shared, pin, 1).code).toBe('PIN_BLOCKED')
  vi.setSystemTime(Date.now() + 300000)
  expect(restored.login(shared, pin, 1).code).toBe('OK')
  expect(restored.find(session.token)?.expiresAt).toEqual(expiresAt)
  expect(restored.reveal().pin).toBe(pin)
  vi.setSystemTime(expiresAt.getTime() - 1)
  expect(service.statsSettings().coHostExpiresAt).toBe(expiresAt.toISOString())
  expect(restored.find(session.token)).toBeDefined()
  vi.setSystemTime(expiresAt)
  expect(service.statsSettings().coHostExpiresAt).toBeNull()
  expect(restored.find(session.token)).toBeUndefined()
  expect(restored.reveal().pin).toBeNull()
  cleanupVenueRecords(db)
  expect(db.select().from(schema.coHostSession).all()).toHaveLength(0)
  expect(service.reveal().pin).toBe(createPinCipher().reveal(encrypted))
})
