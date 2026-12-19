import { betterAuth } from 'better-auth'
import { drizzleAdapter } from '@better-auth/drizzle-adapter'
import { z } from 'zod'
import type { openDatabase } from './index'
import { authOptions } from './auth-options'
import * as schema from './auth-schema'

const config = z.object({
  BETTER_AUTH_SECRET: z.string().trim().min(32),
  BETTER_AUTH_URL: z.url({ protocol: /^https?$/ }).refine(value => {
    const url = new URL(value)
    return value === url.origin || value === url.origin + '/'
  }),
})

export function createAuth(db: ReturnType<typeof openDatabase>) {
  const env = config.safeParse(process.env)
  if (!env.success) {
    throw new Error('BETTER_AUTH_SECRET（32文字以上）と BETTER_AUTH_URL（公開オリジン）を設定してください')
  }
  return betterAuth({
    ...authOptions,
    database: drizzleAdapter(db, { provider: 'sqlite', schema }),
    secret: env.data.BETTER_AUTH_SECRET,
    baseURL: env.data.BETTER_AUTH_URL,
    advanced: { ipAddress: { ipAddressHeaders: ['x-client-ip'] } },
    rateLimit: {
      enabled: true,
      storage: 'memory',
      customRules: { '/sign-in/username': { window: 300, max: 5 } },
    },
  })
}

declare module 'h3' {
  interface H3EventContext {
    auth: Promise<ReturnType<typeof createAuth> | null>
  }
}
