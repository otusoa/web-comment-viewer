import type Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'

export function migrateDatabase(sqlite: Database.Database, migrationsFolder = './db/migrations') {
  if (sqlite.inTransaction) throw new Error('マイグレーションはトランザクション外で開始してください')

  // SQLite は BEGIN 後の foreign_keys 変更を無視する。親テーブルの再作成時に
  // account・session・再設定URLが連鎖削除されないよう、接続を公開する前に移行中だけ切り替える。
  sqlite.pragma('foreign_keys = OFF')
  try {
    if (sqlite.pragma('foreign_keys', { simple: true }) !== 0) {
      throw new Error('マイグレーション用の外部キー設定に失敗しました')
    }
    migrate(drizzle(sqlite), { migrationsFolder })
  } finally {
    sqlite.pragma('foreign_keys = ON')
  }
  if (sqlite.pragma('foreign_key_check', { simple: true }) !== undefined) {
    throw new Error('マイグレーション後の外部キー整合性を確認できませんでした')
  }
}
