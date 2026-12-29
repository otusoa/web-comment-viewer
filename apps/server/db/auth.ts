import { betterAuth } from 'better-auth'
import { drizzleAdapter } from '@better-auth/drizzle-adapter'
import { z } from 'zod'
import type { openDatabase } from './index'
import { authOptions } from './auth-options'
import * as schema from './auth-schema'
import { authAuditAfter, authAuditLogger } from '../utils/auth-audit'

const seconds = z.coerce.number().int().positive().max(2_147_483_647)
const origin = z.url({ protocol: /^https?$/ }).refine(value => {
  const url = new URL(value)
  return value === url.origin || value === url.origin + '/'
}).transform(value => new URL(value).origin)

const config = z.object({
  ADMIN_SESSION_EXPIRES_IN: seconds.default(43200),
  ADMIN_SESSION_UPDATE_AGE: seconds.default(3600),
  BETTER_AUTH_SECRET: z.string().trim().min(32),
  BETTER_AUTH_URL: origin,
  ADDITIONAL_TRUSTED_ORIGINS: z.string().default('')
    .transform(value => value.split(',').map(item => item.trim()).filter(Boolean))
    .pipe(z.array(origin)),
}).refine(env => env.ADMIN_SESSION_UPDATE_AGE < env.ADMIN_SESSION_EXPIRES_IN, {
  path: ['ADMIN_SESSION_UPDATE_AGE'],
})

export function createAuth(db: ReturnType<typeof openDatabase>) {
  const env = config.safeParse(process.env)
  if (!env.success) {
    const fields = env.error.issues.map(issue => issue.path.join('.'))
    throw new Error(`認証設定を確認してください（${fields.join('、')}）。更新間隔は有効期限より短くしてください`)
  }
  return betterAuth({
    ...authOptions,
    logger: authAuditLogger,
    hooks: { after: authAuditAfter },
    database: drizzleAdapter(db, { provider: 'sqlite', schema }),
    secret: env.data.BETTER_AUTH_SECRET,
    baseURL: env.data.BETTER_AUTH_URL,
    trustedOrigins: [env.data.BETTER_AUTH_URL, ...env.data.ADDITIONAL_TRUSTED_ORIGINS],
    session: {
      expiresIn: env.data.ADMIN_SESSION_EXPIRES_IN,
      updateAge: env.data.ADMIN_SESSION_UPDATE_AGE,
      // ログアウトやパスワード変更による失効を毎回 DB で確認する。
      cookieCache: { enabled: false },
    },
    advanced: {
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip', 'x-forwarded-for'] },
      useSecureCookies: env.data.BETTER_AUTH_URL.startsWith('https:'),
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax' },
    },
    rateLimit: {
      enabled: true,
      storage: 'memory',
      customRules: { '/sign-in/username': { window: 300, max: 5 } },
    },
  })
}

declare module 'h3' {
  interface H3EventContext {
    db: ReturnType<typeof openDatabase>
    trustedOrigins: ReadonlySet<string>
    auth: Promise<ReturnType<typeof createAuth> | null>
  }
}
