import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import * as schema from './schema'
import { databasePath } from './path'

export function openDatabase(path = databasePath()) {
  mkdirSync(dirname(path), { recursive: true })
  const sqlite = new Database(path)
  try {
    sqlite.pragma('foreign_keys = ON')
    sqlite.pragma('journal_mode = WAL')
    const db = drizzle(sqlite, { schema })
    migrate(db, { migrationsFolder: './db/migrations' })
    return db
  } catch (error) {
    sqlite.close()
    throw error
  }
}
