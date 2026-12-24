import { createCipheriv, createDecipheriv, randomBytes, randomInt } from 'node:crypto'

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function createPinCipher(coHost = false) {
  const raw = process.env.VENUE_ENCRYPTION_KEY
  if (!raw || !/^[0-9a-f]{64}$/i.test(raw) || raw === process.env.BETTER_AUTH_SECRET?.trim()) {
    throw new Error('VENUE_ENCRYPTION_KEY に認証用とは異なる32バイトの鍵を16進数で設定してください')
  }
  const key = Buffer.from(raw, 'hex')

  function issue(previous?: string) {
    let pin: string
    do {
      pin = coHost
        ? Array.from({ length: 12 }, () => alphabet[randomInt(alphabet.length)]).join('')
        : randomInt(1_000_000).toString().padStart(6, '0')
    } while (pin === previous)
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    const encrypted = Buffer.concat([cipher.update(pin, 'ascii'), cipher.final()])
    return Buffer.concat([iv, encrypted, cipher.getAuthTag()]).toString('base64')
  }

  function reveal(value: string) {
    try {
      // 12バイトの初期化ベクトル、6または12バイトの暗号文、16バイトの認証タグ。
      const bytes = Buffer.from(value, 'base64')
      if (bytes.length !== (coHost ? 40 : 34) || bytes.toString('base64') !== value) throw new Error()
      const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
      decipher.setAuthTag(bytes.subarray(-16))
      const pin = decipher.update(bytes.subarray(12, -16), undefined, 'utf8') + decipher.final('utf8')
      if (!(coHost ? /^[A-HJ-NP-Z2-9]{12}$/ : /^\d{6}$/).test(pin)) throw new Error()
      return pin
    } catch {
      throw new Error('保存済みPINを復号できません。発行時のVENUE_ENCRYPTION_KEYを確認してください')
    }
  }
  return { issue, reveal }
}
