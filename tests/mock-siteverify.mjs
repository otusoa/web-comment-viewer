// 統合テストの子プロセスだけで外部通信を差し替える。
const originalFetch = globalThis.fetch
let attempts = 0
let key
globalThis.fetch = async (url, options) => {
  if (url !== 'https://challenges.cloudflare.com/turnstile/v0/siteverify') return originalFetch(url, options)
  const { response, idempotency_key } = JSON.parse(options.body)
  if (response === 'offline') {
    key ??= idempotency_key
    if (!key || key !== idempotency_key || ++attempts > 4) return Response.json({ success: false })
    throw new Error('通信エラー')
  }
  return Response.json({
    success: !['invalid', 'expired'].includes(response) && (!attempts || attempts === 4),
    hostname: response === 'wrong-host' ? 'other.example' : '127.0.0.1',
    action: response,
  })
}
