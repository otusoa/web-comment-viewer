import '../load-env.ts'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import Database from 'better-sqlite3'
import { databasePath } from './path.ts'
import { migrateDatabase } from './migrate.ts'

const path = databasePath()
mkdirSync(dirname(path), { recursive: true })
const sqlite = new Database(path)
try {
  migrateDatabase(sqlite)
} finally {
  sqlite.close()
}
