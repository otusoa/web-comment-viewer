import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { test, expect } from 'vitest'
import { cleanupVenueRecords } from '../db/cleanup'
import * as schema from '../db/schema'

test('期限切れの入場・PIN記録を削除し、有効な記録と最近の失敗を残す', ({ onTestFinished }) => {
  const sqlite = new Database(':memory:')
  onTestFinished(() => { sqlite.close() })
  const db = drizzle(sqlite, { schema })
  migrate(db, { migrationsFolder: import.meta.dirname + '/../db/migrations' })
  const now = new Date('2026-12-20T00:00:00Z')
  const later = new Date(now.getTime() + 1)
  const old = new Date('2026-12-13T00:00:00Z')
  db.insert(schema.venue).values({ id: '1' }).run()
  for (const [id, expiresAt] of [['expired', now], ['active', later]] as const) {
    db.insert(schema.venueSession).values({ id, expiresAt, venueId: '1', tokenHash: id, accessVersion: 0 }).run()
  }
  db.insert(schema.pinAttempt).values([
    { browserIdHash: 'released', blockedUntil: now, updatedAt: now },
    { browserIdHash: 'blocked', blockedUntil: later, updatedAt: old },
    { browserIdHash: 'old', updatedAt: old },
    { browserIdHash: 'recent', updatedAt: now },
  ]).run()

  cleanupVenueRecords(db, now)
  expect(db.select().from(schema.venueSession).all().map(row => row.id)).toEqual(['active'])
  expect(db.select().from(schema.pinAttempt).all().map(row => row.browserIdHash).sort()).toEqual(['blocked', 'recent'])
})
