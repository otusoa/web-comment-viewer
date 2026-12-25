import { randomUUID } from 'node:crypto'
import { and, eq, ne } from 'drizzle-orm'
import { z } from 'zod'
import type { openDatabase } from './index'
import type { createAuth } from './auth'
import { account, session, user } from './auth-schema'
import { logger } from '../utils/logger'

export const adminId = 'admin'

export type DbOrTx = Parameters<Parameters<ReturnType<typeof openDatabase>['transaction']>[0]>[0] | ReturnType<typeof openDatabase>

export function createCredentialUser(
  tx: DbOrTx,
  params: {
    id: string
    name: string
    username: string
    displayUsername: string
    email: string
    role: 'admin' | 'operator'
    passwordHash: string
  },
) {
  tx.insert(user).values({
    id: params.id,
    email: params.email,
    name: params.name,
    username: params.username,
    displayUsername: params.displayUsername,
    role: params.role,
    banned: false,
  }).run()
  tx.insert(account).values({
    id: randomUUID(),
    accountId: params.id,
    userId: params.id,
    providerId: 'credential',
    password: params.passwordHash,
  }).run()
}

export function readAdminConfig() {
  const result = z.object({
    ADMIN_USERNAME: z.string().regex(/^[a-zA-Z0-9_.]{3,30}$/),
    ADMIN_PASSWORD: z.string().min(8).max(128).refine(value => value.trim().length > 0),
  }).safeParse(process.env)
  if (!result.success) {
    const fields = result.error.issues.map(issue => issue.path.join('.'))
    throw new Error(`管理者の環境変数を確認してください（${fields.join('、')}）`)
  }
  return result.data
}

export async function syncAdmin(
  db: ReturnType<typeof openDatabase>,
  auth: ReturnType<typeof createAuth>,
  config: ReturnType<typeof readAdminConfig>,
) {
  const { password } = await auth.$context
  const { ADMIN_USERNAME: name, ADMIN_PASSWORD: value } = config
  const normalizedUsername = name.toLowerCase()
  const profile = { name, username: normalizedUsername, displayUsername: name, role: 'admin' as const, banned: false }

  const admins = db.select().from(user).where(eq(user.role, 'admin')).limit(2).all()
  const current = admins[0]
  if (admins.length > 1 || (current && current.id !== adminId)) {
    throw new Error('単一管理者の設定と既存ユーザーが一致しません')
  }

  // 環境変数の管理者名が運営者と衝突した場合は起動を中止する
  const conflict = db.select({ id: user.id })
    .from(user)
    .where(and(eq(user.username, normalizedUsername), ne(user.id, adminId)))
    .limit(1)
    .get()
  if (conflict) {
    logger.error({ event: 'admin.username_conflict', username: normalizedUsername }, '環境変数の管理者ユーザー名が既存の運営者と衝突しています')
    throw new Error('環境変数の管理者ユーザー名が既存の運営者と衝突しています')
  }

  if (!current) {
    const existingById = db.select({ id: user.id }).from(user).where(eq(user.id, adminId)).get()
    if (existingById) {
      throw new Error('単一管理者の設定と既存ユーザーが一致しません')
    }
    const hash = await password.hash(value)
    db.transaction(tx => {
      // Better Auth の必須列を満たす内部用の値。ログインやメール送信には使わない。
      createCredentialUser(tx, {
        id: adminId,
        email: 'admin@cp-lt.invalid',
        name,
        username: normalizedUsername,
        displayUsername: name,
        role: 'admin',
        passwordHash: hash,
      })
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
  const changed = current.displayUsername !== name || current.username !== normalizedUsername || current.name !== name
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
