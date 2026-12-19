import { betterAuth } from 'better-auth'
import { authOptions } from './auth-options'
import { drizzleAdapter } from '@better-auth/drizzle-adapter'
import { drizzle } from 'drizzle-orm/better-sqlite3'

// CLI の生成専用。実データベースへの接続やマイグレーションは行わない。
export const auth = betterAuth({
  database: drizzleAdapter(drizzle.mock(), { provider: 'sqlite' }),
  ...authOptions,
})
