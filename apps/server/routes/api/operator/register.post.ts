import { randomUUID } from 'node:crypto'
import { and, eq, gt, isNull } from 'drizzle-orm'
import { HTTPError, defineHandler, readBody } from 'h3'
import { normalizeDisplayName, validatePassword, validateUsername } from 'shared'
import { z } from 'zod'
import { createCredentialUser } from '../../../db/admin'
import { operatorInvitation, user } from '../../../db/schema'
import { getClientIp } from '../../../utils/comment-rate-limit'
import { checkTokenRateLimit, hashOpaqueToken } from '../../../utils/operator-tokens'
import { getOperatorSession } from '../../../utils/require-admin'
import { verifyTurnstile } from '../../../utils/turnstile'

const bodySchema = z.object({
  token: z.string().min(1).max(200),
  username: z.string(),
  displayName: z.string(),
  password: z.string(),
})

export default defineHandler(async (event) => {
  if (await getOperatorSession(event)) {
    throw new HTTPError({ status: 409, message: 'すでに管理画面にログインしています。ログアウトしてから操作してください。' })
  }
  const auth = await event.context.auth
  if (!auth) throw new HTTPError({ status: 503 })

  const raw = await readBody(event).catch(() => null)
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) throw new HTTPError({ status: 400 })

  const tokenHash = hashOpaqueToken(parsed.data.token)
  const ip = getClientIp(event)
  if (!checkTokenRateLimit('execute', ip, tokenHash)) {
    throw new HTTPError({ status: 429, message: '試行回数が上限に達しました。しばらく待ってからやり直してください。' })
  }

  await verifyTurnstile(event, 'admin_login')

  const { username, displayName, password: rawPassword } = parsed.data
  if (!validateUsername(username)) {
    throw new HTTPError({ status: 400, message: 'ユーザー名は3〜30文字の半角英数字・アンダースコア・ピリオドで入力してください。' })
  }
  const normalizedDisplay = normalizeDisplayName(displayName)
  if (!normalizedDisplay) {
    throw new HTTPError({ status: 400, message: '表示名は1〜50文字（制御文字・改行不可）で入力してください。' })
  }
  if (!validatePassword(rawPassword)) {
    throw new HTTPError({ status: 400, message: 'パスワードは8〜128文字（空白のみ不可）で入力してください。' })
  }

  const normalizedUsername = username.toLowerCase()
  const { password } = await auth.$context
  const passwordHash = await password.hash(rawPassword)
  const now = new Date()
  const newUserId = randomUUID()

  let outcome: 'ok' | 'invalid_token' | 'username_taken'
  try {
    outcome = event.context.db.transaction(tx => {
      const updated = tx.update(operatorInvitation)
        .set({ usedAt: now })
        .where(and(
          eq(operatorInvitation.tokenHash, tokenHash),
          isNull(operatorInvitation.usedAt),
          isNull(operatorInvitation.revokedAt),
          gt(operatorInvitation.expiresAt, now),
        ))
        .run()

      if (updated.changes !== 1) {
        return 'invalid_token' as const
      }

      const existing = tx.select({ id: user.id })
        .from(user)
        .where(eq(user.username, normalizedUsername))
        .get()
      if (existing) {
        throw new Error('USERNAME_TAKEN')
      }

      createCredentialUser(tx, {
        id: newUserId,
        email: `${newUserId}@cp-lt.invalid`,
        name: normalizedDisplay,
        username: normalizedUsername,
        displayUsername: username,
        role: 'operator',
        passwordHash,
      })

      return 'ok' as const
    })
  } catch (err: unknown) {
    if (err instanceof Error && err.message === 'USERNAME_TAKEN') {
      outcome = 'username_taken'
    } else {
      throw err
    }
  }

  if (outcome === 'invalid_token') {
    throw new HTTPError({ status: 404, message: '招待URLが無効か、有効期限が切れています。' })
  }
  if (outcome === 'username_taken') {
    throw new HTTPError({ status: 409, message: 'このユーザー名は既に使用されています。' })
  }

  return { ok: true }
})
