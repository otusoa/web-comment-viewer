import type { H3Event } from 'h3'
import { afterEach, expect, test, vi } from 'vitest'
import { getClientIp } from '../utils/comment-rate-limit'

afterEach(() => { vi.unstubAllEnvs() })

const ip = '192.0.2.1'

function resolveIp(client?: string, received = 'test-key', secret = 'test-key') {
  vi.stubEnv('CLOUDFLARE_ORIGIN_SECRET', secret)
  const headers = new Headers({ 'X-Forwarded-For': '192.0.2.2, 192.0.2.3' })
  if (received) headers.set('X-Origin-Secret', received)
  if (client) headers.set('CF-Connecting-IP', client)
  return getClientIp({ req: { ip, headers } } as H3Event)
}

test.each(['203.0.113.1', '2001:db8::1'])('Cloudflareの接続元IPを優先する %s', ip => {
  expect(resolveIp(ip)).toBe(ip)
})

test.each(['', 'wrong', 'fake-key'])('秘密値の欠落・不一致では転送ヘッダーを無視する %s', value => {
  expect(resolveIp('203.0.113.1', value)).toBe(ip)
})

test('未設定・IP欠落・不正値では接続元を使う', () => {
  expect(resolveIp('203.0.113.1', 'test-key', '')).toBe(ip)
  expect(resolveIp()).toBe(ip)
  expect(resolveIp('203.0.113.1, 203.0.113.2')).toBe(ip)
})
