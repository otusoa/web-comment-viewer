import type { H3Event } from 'h3'
import { afterEach, expect, test, vi } from 'vitest'
import { prepareLogin, runLogin } from '../utils/operator-login'

function event(cookie = '') {
  return {
    req: { headers: new Headers({ cookie }) },
    res: { headers: new Headers() },
  } as H3Event
}

function issue() {
  const request = event()
  prepareLogin(request)
  return request.res.headers.getSetCookie()[0].split(';')[0]
}

afterEach(() => { vi.useRealTimers() })

test('未使用の受付票を1万件以上発行しても他の利用者の受付票は有効', async () => {
  const first = issue()
  for (let i = 0; i < 10001; i++) issue()
  await expect(runLogin(event(first), async () => 'ok')).resolves.toBe('ok')
})

test('有効期限・ID・署名の変更と期限切れは認証前に拒否する', async () => {
  vi.useFakeTimers()
  const ticket = issue()
  const [prefix, id, signature] = ticket.split('.')
  const login = vi.fn(async () => 'ok')
  const change = (value: string) => (value[0] === 'a' ? 'b' : 'a') + value.slice(1)
  for (const value of [
    'cp_lt_login=' + (Date.now() + 3600000) + '.' + id + '.' + signature,
    prefix + '.' + change(id) + '.' + signature,
    prefix + '.' + id + '.' + change(signature),
    'cp_lt_login=invalid',
  ]) {
    await expect(runLogin(event(value), login)).rejects.toMatchObject({ status: 428 })
  }
  vi.advanceTimersByTime(1800000)
  await expect(runLogin(event(ticket), login)).rejects.toMatchObject({ status: 428 })
  expect(login).not.toHaveBeenCalled()
})

test('失敗時に解放し、認証中は排他し、使用済み記録は元の期限で削除する', async () => {
  vi.useFakeTimers()
  const ticket = issue()
  expect(vi.getTimerCount()).toBe(0)
  await runLogin(event(ticket), async () => new Response(null, { status: 401 }))
  vi.advanceTimersByTime(1799000)
  const login = vi.fn(async () => 'ok')
  const first = runLogin(event(ticket), login)
  await expect(runLogin(event(ticket), login)).rejects.toMatchObject({ status: 409 })
  await expect(first).resolves.toBe('ok')
  await expect(runLogin(event(ticket), login)).rejects.toMatchObject({ status: 428 })
  expect(login).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(1)
  vi.advanceTimersByTime(1000)
  expect(vi.getTimerCount()).toBe(0)
})
