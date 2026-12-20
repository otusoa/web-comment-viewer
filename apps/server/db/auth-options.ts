import { username } from 'better-auth/plugins/username'

// CLI と実行時でプラグインと認証方式を一致させる。
export const authOptions = {
  emailAndPassword: { enabled: true, disableSignUp: true },
  plugins: [username()],
}
