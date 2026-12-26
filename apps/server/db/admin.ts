import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { openDatabase } from './index'
import type { createAuth } from './auth'
import { account, session, user } from './auth-schema'
import { logger } from '../utils/logger'

export const adminId = 'admin'

export const usernameRule = z.string().regex(/^[a-zA-Z0-9_.]{3,30}$/)
export const passwordRule = z.string().min(8).max(128).refine(value => !!value.trim())
export const nameRule = z.string().regex(/^[^\p{Cc}\p{Zl}\p{Zp}]+$/u).trim().min(1).max(50)

export type Database = ReturnType<typeof openDatabase>
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0]

export function createCredentialUser(tx: Transaction, id: string, name: string, displayUsername: string, hash: string) {
  tx.insert(user).values({
    id, name, displayUsername, username: displayUsername.toLowerCase(),
    role: id === adminId ? 'admin' : 'operator', email: id + '@cp-lt.invalid',
  }).run()
  tx.insert(account).values({
    id: randomUUID(), accountId: id, userId: id, providerId: 'credential', password: hash,
  }).run()
}

export function readAdminConfig() {
  const result = z.object({
    ADMIN_USERNAME: usernameRule,
    ADMIN_PASSWORD: passwordRule,
  }).safeParse(process.env)
  if (!result.success) {
    const fields = result.error.issues.map(issue => issue.path.join('.'))
    throw new Error(`管理者の環境変数を確認してください（${fields.join('、')}）`)
  }
  return result.data
}

export function syncAdmin(
  db: ReturnType<typeof openDatabase>,
  auth: ReturnType<typeof createAuth>,
  config: ReturnType<typeof readAdminConfig>,
) {
  // Nitro の起動中に衝突を同期的に検出する。
  const owner = db.select().from(user).where(eq(user.username, config.ADMIN_USERNAME.toLowerCase())).get()
  if (owner && owner.role !== 'admin') {
    logger.error({ event: 'admin.username.conflict' }, '管理者のユーザー名が運営者と重複しています')
    throw new Error('管理者のユーザー名が運営者と重複しています')
  }
  const users = db.select().from(user).where(eq(user.role, 'admin')).limit(2).all()
  const current = users[0]
  if (users.length > 1 || (current && current.id !== adminId)) {
    throw new Error('単一管理者の設定と既存ユーザーが一致しません')
  }
  return synchronize(db, auth, config, current)
}

async function synchronize(
  db: Database,
  auth: ReturnType<typeof createAuth>,
  config: ReturnType<typeof readAdminConfig>,
  current?: typeof user.$inferSelect,
) {
  const { ADMIN_USERNAME: name, ADMIN_PASSWORD: value } = config
  const profile = { name, username: name.toLowerCase(), displayUsername: name }
  const { password } = await auth.$context
  if (!current) {
    const hash = await password.hash(value)
    db.transaction(tx => {
      createCredentialUser(tx, adminId, name, name, hash)
    })
    logger.info({ event: 'admin.created' }, '管理者を作成しました')
    return
  }

  const accounts = db.select().from(account).where(eq(account.userId, adminId)).all()
  const credential = accounts[0]
  if (accounts.length !== 1 || credential.providerId !== 'credential' || !credential.password) {
    throw new Error('管理者の認証情報を確認できません')
  }
  const matches = await password.verify({ hash: credential.password, password: value })
  const changed = current.displayUsername !== name || current.username !== profile.username
  if (matches && !changed) return

  // SQLite の同期トランザクションに入る前にハッシュ計算を済ませる。
  const hash = matches ? null : await password.hash(value)
  db.transaction(tx => {
    if (changed) tx.update(user).set(profile).where(eq(user.id, adminId)).run()
    if (hash) {
      tx.update(account).set({ password: hash }).where(eq(account.id, credential.id)).run()
      tx.delete(session).where(eq(session.userId, adminId)).run()
    }
  })
  logger.info({ event: hash ? 'admin.password.updated' : 'admin.profile.updated' }, '管理者情報を更新しました')
}
