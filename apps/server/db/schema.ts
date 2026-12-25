import { sql } from 'drizzle-orm'
import { check, index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { user } from './auth-schema'

export * from './auth-schema'

const date = () => integer({ mode: 'timestamp_ms' })
const timestamps = () => ({
  createdAt: date().notNull().default(sql`(unixepoch('subsec') * 1000)`),
  updatedAt: date().notNull().default(sql`(unixepoch('subsec') * 1000)`).$onUpdate(() => new Date()),
})

export const venue = sqliteTable('venue', {
  id: text().primaryKey().default('1'),
  isOpen: integer({ mode: 'boolean' }).notNull().default(false),
  pinEnabled: integer({ mode: 'boolean' }).notNull().default(true),
  encryptedPin: text(),
  encryptedCoHostPin: text(),
  // 専用PINが存在し期限がnullなら、現在の開催終了時に失効する。
  coHostPinExpiresAt: date(),
  coHostAccessVersion: integer().notNull().default(0),
  accessVersion: integer().notNull().default(0),
  // 設定の競合検知と入場権限の失効を別々に管理する
  revision: integer().notNull().default(0),
  openedAt: date(),
  ...timestamps(),
}, t => [
  check('single_venue', sql`${t.id} = '1'`),
  check('venue_state', sql`(${t.isOpen} = 0 AND ${t.encryptedPin} IS NULL AND ${t.openedAt} IS NULL)
    OR (${t.isOpen} = 1 AND ${t.encryptedPin} IS NOT NULL AND ${t.openedAt} IS NOT NULL)`),
])

export const venueSession = sqliteTable('venueSession', {
  id: text().primaryKey(),
  venueId: text().notNull().references(() => venue.id, { onDelete: 'cascade' }),
  tokenHash: text().notNull().unique(),
  accessVersion: integer().notNull(),
  entryMethod: text().notNull().default('pin'),
  authSourceId: text(),
  authSessionId: text(),
  createdAt: date().notNull().default(sql`(unixepoch('subsec') * 1000)`),
  expiresAt: date().notNull(),
}, t => [
  index('venue_session_expiry').on(t.expiresAt),
  index('venue_session_auth').on(t.authSourceId, t.authSessionId),
])

export const operatorInvitation = sqliteTable('operatorInvitation', {
  id: text().primaryKey(),
  tokenHash: text().notNull().unique(),
  expiresAt: date().notNull(),
  usedAt: date(),
  revokedAt: date(),
  createdAt: date().notNull().default(sql`(unixepoch('subsec') * 1000)`),
}, t => [index('operator_invitation_expiry').on(t.expiresAt)])

export const passwordResetToken = sqliteTable('passwordResetToken', {
  id: text().primaryKey(),
  userId: text().notNull().references(() => user.id, { onDelete: 'cascade' }),
  tokenHash: text().notNull().unique(),
  expiresAt: date().notNull(),
  usedAt: date(),
  revokedAt: date(),
  createdAt: date().notNull().default(sql`(unixepoch('subsec') * 1000)`),
}, t => [
  index('password_reset_user').on(t.userId),
  index('password_reset_expiry').on(t.expiresAt),
])

export const coHostSession = sqliteTable('coHostSession', {
  id: text().primaryKey(),
  venueId: text().notNull().references(() => venue.id, { onDelete: 'cascade' }),
  tokenHash: text().notNull().unique(),
  accessVersion: integer().notNull(),
  createdAt: date().notNull().default(sql`(unixepoch('subsec') * 1000)`),
  expiresAt: date(),
}, t => [index('co_host_expiry').on(t.expiresAt)])

export const pinAttempt = sqliteTable('pinAttempt', {
  purpose: text().notNull().default('entry'),
  browserIdHash: text().primaryKey(),
  failures: integer().notNull().default(0),
  blockedUntil: date(),
  ...timestamps(),
})
