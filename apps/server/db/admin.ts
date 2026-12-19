import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { openDatabase } from './index'
import type { createAuth } from './auth'
import { account, session, user } from './auth-schema'
import { logger } from '../utils/logger'

export const adminId = 'admin'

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
  const profile = { name, username: name.toLowerCase(), displayUsername: name }
  const users = db.select().from(user).limit(2).all()
  const current = users[0]
  if (users.length > 1 || (current && current.id !== adminId)) {
    throw new Error('単一管理者の設定と既存ユーザーが一致しません')
  }
  if (!current) {
    const hash = await password.hash(value)
    db.transaction(tx => {
      // Better Auth の必須列を満たす内部用の値。ログインやメール送信には使わない。
      tx.insert(user).values({ id: adminId, email: 'admin@cp-lt.invalid', ...profile }).run()
      tx.insert(account).values({
        id: randomUUID(), accountId: adminId, userId: adminId,
        providerId: 'credential', password: hash,
      }).run()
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
