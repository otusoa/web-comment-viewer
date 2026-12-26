import Database from 'better-sqlite3'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { expect, test } from 'vitest'
import { migrateDatabase } from '../db/migrate'

const folder = import.meta.dirname + '/../db/migrations'
const migrations = readMigrationFiles({ migrationsFolder: folder })

function previousDatabase(count: number) {
  const sqlite = new Database(':memory:')
  sqlite.exec('CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)')
  const record = sqlite.prepare('INSERT INTO __drizzle_migrations(hash, created_at) VALUES (?, ?)')
  for (const migration of migrations.slice(0, count)) {
    for (const statement of migration.sql) sqlite.exec(statement)
    record.run(migration.hash, migration.folderMillis)
  }
  return sqlite
}

test.for([3, 4, 5])('旧DB（適用済み%d件）から認証情報を保持して移行・再起動できる', (count, { onTestFinished }) => {
  const sqlite = previousDatabase(count)
  onTestFinished(() => { sqlite.close() })
  sqlite.exec(`
    INSERT INTO user(id,name,email,username,display_username) VALUES ('admin','Admin','admin@cp-lt.invalid','admin','Admin');
    INSERT INTO account(id,account_id,provider_id,user_id,password,updated_at) VALUES ('a','admin','credential','admin','hash',1);
    INSERT INTO session(id,expires_at,token,updated_at,user_id) VALUES ('s',9999999999999,'token',1,'admin');
    INSERT INTO venue(id,isOpen,openedAt,encryptedPin) VALUES ('1',1,1,'encrypted');
    INSERT INTO coHostSession(id,venueId,tokenHash,accessVersion) VALUES ('c','1','host',0);
    INSERT INTO venueSession(id,venueId,tokenHash,accessVersion,expiresAt) VALUES ('v','1','entry',0,9999999999999);
  `)
  if (count >= 4) {
    sqlite.exec(`
      UPDATE user SET role='admin';
      INSERT INTO user(id,name,email,role,banned) VALUES ('op','Op','op@cp-lt.invalid','operator',1);
      INSERT INTO operatorInvitation(id,tokenHash,createdAt,expiresAt,usedAt) VALUES ('i','invite',1,1234,42);
      INSERT INTO passwordResetToken(id,userId,tokenHash,createdAt,expiresAt,revokedAt) VALUES ('r','op','reset',1,1234,77);
    `)
    if (count === 4) sqlite.exec("UPDATE venueSession SET entryMethod='admin',authSourceId='admin',authSessionId='s'")
    else sqlite.exec("UPDATE venueSession SET method='admin',sourceUser='admin',sourceId='s'")
  }
  for (let i = 0; i < 3; i++) migrateDatabase(sqlite, folder)
  const one = (sql: string) => sqlite.prepare(sql).get()
  expect(one('SELECT count(*) AS n FROM __drizzle_migrations')).toEqual({ n: migrations.length })
  expect(one("SELECT username,role FROM user WHERE id='admin'")).toEqual({ username: 'admin', role: 'admin' })
  expect(one('SELECT password FROM account')).toEqual({ password: 'hash' })
  expect(one('SELECT token FROM session')).toEqual({ token: 'token' })
  expect(one('SELECT isOpen,encryptedPin,commentsPaused FROM venue')).toEqual({ isOpen: 1, encryptedPin: 'encrypted', commentsPaused: 0 })
  expect(one('SELECT tokenHash FROM coHostSession')).toEqual({ tokenHash: 'host' })
  const entry = one('SELECT method,sourceUser,sourceId FROM venueSession')
  if (count >= 4) {
    expect(entry).toEqual({ method: 'admin', sourceUser: 'admin', sourceId: 's' })
    expect(one("SELECT role,banned FROM user WHERE id='op'")).toEqual({ role: 'operator', banned: 1 })
    expect(one('SELECT tokenHash,usedAt FROM operatorInvitation')).toEqual({ tokenHash: 'invite', usedAt: 42 })
    expect(one('SELECT tokenHash,revokedAt FROM passwordResetToken')).toEqual({ tokenHash: 'reset', revokedAt: 77 })
  } else {
    // 旧仕様の入場は認証元を復元できないので、0003で再入場が必要になる。
    expect(entry).toBeUndefined()
  }
  expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1)
  expect(sqlite.pragma('foreign_key_check')).toEqual([])
  expect(sqlite.pragma('integrity_check', { simple: true })).toBe('ok')
  expect(() => sqlite.exec("INSERT INTO user(id,name,email,role) VALUES ('x','X','x','admin')")).toThrow()
  expect(() => sqlite.exec("INSERT INTO user(id,name,email,role) VALUES ('x','X','x','unknown')")).toThrow()
})

test('移行失敗時はDDLと履歴をロールバックし、外部キー制約を復元する', ({ onTestFinished }) => {
  const sqlite = previousDatabase(4)
  onTestFinished(() => { sqlite.close() })
  sqlite.exec("INSERT INTO user(id,name,email,role) VALUES ('unknown','Unknown','unknown','invalid')")
  expect(() => migrateDatabase(sqlite, folder)).toThrow()
  expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1)
  expect(sqlite.prepare('SELECT count(*) AS n FROM __drizzle_migrations').get()).toEqual({ n: 4 })
  expect(sqlite.prepare('SELECT role FROM user').get()).toEqual({ role: 'invalid' })
  expect(sqlite.prepare('SELECT entryMethod FROM venueSession').all()).toEqual([])
})
