import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempDisposableSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, vi } from 'vitest'

test.each([
  ['site', '', '両方のキー'],
  ['1x00000000000000000000AA', 'secret', 'テストキー'],
  ['site', '1x0000000000000000000000000000000AA', 'テストキー'],
])('本番ビルドでTurnstileの設定不備を拒否する（%#）', (siteKey, secret, message) => {
  const result = spawnSync(process.execPath, ['.output/server/index.mjs'], {
    cwd: new URL('../apps/server/', import.meta.url),
    env: {
      ...process.env, NODE_ENV: 'development', HOST: '127.0.0.1', PORT: '0',
      TURNSTILE_ENABLED: 'true', TURNSTILE_SITE_KEY: siteKey, TURNSTILE_SECRET_KEY: secret,
      DATABASE_URL: 'invalid',
    },
    encoding: 'utf8', timeout: 4000, windowsHide: true,
  })
  assert.ok(result.status && result.status !== 0)
  assert.ok((result.stderr + result.stdout).includes(message))
})

// pnpm test で生成した本番ビルドを一時DBで起動する。
test.for([false, true])('本番の画面配信・入場・登壇・コメント・権限失効（Turnstile %s）', { timeout: 60000 }, async (enabled, t) => {
  const listener = createServer().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const address = listener.address()
  assert.ok(address && typeof address !== 'string')
  listener.close()
  await once(listener, 'close')

  const origin = 'http://127.0.0.1:' + address.port
  const dir = mkdtempDisposableSync(join(tmpdir(), 'cp-lt-'))
  const password = randomBytes(24).toString('hex')
  const preload = new URL('./mock-siteverify.mjs', import.meta.url).href
  const server = spawn(process.execPath, ['--import', preload, '.output/server/index.mjs'], {
    cwd: new URL('../apps/server/', import.meta.url),
    windowsHide: true,
    env: {
      ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(address.port),
      TURNSTILE_ENABLED: String(enabled), TURNSTILE_SITE_KEY: 'site', TURNSTILE_SECRET_KEY: 'secret',
      ADMIN_USERNAME: 'tester', ADMIN_PASSWORD: password,
      CLOUDFLARE_ORIGIN_SECRET: 'test-origin',
      DATABASE_URL: 'file:' + join(dir.path, 'test.sqlite'),
      BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
      VENUE_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    },
  })
  t.onTestFinished(async () => {
    if (server.exitCode === null && server.signalCode === null) {
      const exited = once(server, 'exit')
      server.kill()
      await exited
    }
    dir.remove()
  })
  server.stderr.pipe(process.stderr)
  server.stdout.resume()
  await vi.waitFor(async () => {
    const response = await fetch(origin + '/api/health', { signal: AbortSignal.timeout(1000) })
    assert.deepEqual(await response.json(), { status: 'ok' })
  }, { timeout: 10000, interval: 100 })

  async function request(path: string, cookie = '', body?: object, status = 200, token?: string) {
    const action = path === '/api/auth/sign-in/username' ? 'admin_login'
      : path === '/api/venue/enter' ? 'room_entry' : ''
    const headers = new Headers({ origin, cookie, 'content-type': 'application/json' })
    if (enabled && action && token !== '') headers.set('x-turnstile-token', token ?? action)
    const response = await fetch(origin + path, {
      method: body ? (path === '/api/admin/venue' ? 'PATCH' : 'POST') : 'GET',
      headers,
      body: JSON.stringify(body),
    })
    assert.equal(response.status, status, path + ' HTTP ' + response.status)
    return response
  }
  function cookieOf(response: Response, prefix: string) {
    const cookie = response.headers.getSetCookie().find(value => value.startsWith(prefix))
    assert.ok(cookie, prefix)
    return cookie.split(';')[0]
  }
  const waitFor = (socket: WebSocket, event: string) =>
    once(socket, event, { signal: AbortSignal.timeout(5000) }).then(([value]) => value)
  function presenter(cookie: string, token?: string) {
    const socket = new WebSocket(origin.replace('http:', 'ws:') + '/ws/presenter', {
      headers: { origin, cookie },
    })
    socket.onopen = () => socket.send(JSON.stringify({ type: 'player.join', token }))
    return socket
  }

  for (const path of ['/', '/rooms/1', '/rooms/1/player', '/rooms/1/post', '/admin', '/admin/login', '/pub/how', '/pub/license']) {
    assert.match(await (await request(path)).text(), /id="app"/)
  }
  for (const path of ['/rooms/unknown/page', '/api/missing', '/ws/missing', '/assets/missing.js']) {
    const response = await fetch(origin + path, { headers: { Accept: 'text/html' } })
    assert.equal(response.status, 404, path)
    const html = await response.text()
    if (path === '/rooms/unknown/page') assert.match(html, /id="app" data-error-status="404"/)
    else assert.doesNotMatch(html, /id="app"/)
  }
  assert.deepEqual(await (await request('/api/turnstile')).json(), enabled ? { enabled, siteKey: 'site' } : { enabled })
  if (enabled) {
    for (const token of ['', 'invalid', 'expired', 'room_entry', 'wrong-host']) {
      const rejected = await request('/api/auth/sign-in/username', '', { username: 'tester', password }, 403, token)
      assert.equal(rejected.headers.has('set-cookie'), false)
    }
  }
  const login = await request('/api/auth/sign-in/username', '', { username: 'tester', password })
  const admin = cookieOf(login, 'better-auth.session_token=')
  const enter = '/api/venue/enter'
  const venue = '/api/admin/venue'
  const comments = '/api/comments'
  const closed = await request(enter, '', {}, 403)
  assert.deepEqual(await closed.json(), { code: 'VENUE_CLOSED' })
  await request(venue, admin, { revision: 0, isOpen: true })
  await request(venue, admin, { revision: 0, isOpen: false }, 409)
  if (enabled) await request(enter, admin, {}, 403, '')
  await request(enter, admin, {})
  const challenge = await request(enter, '', {}, 403)
  assert.deepEqual(await challenge.json(), { code: 'PIN_REQUIRED' })
  const browser = cookieOf(challenge, 'cp_lt_browser=')
  if (enabled) {
    for (const token of ['', 'admin_login', 'wrong-host', 'expired', 'invalid']) {
      const denied = await request(enter, browser, { pin: '123456' }, 403, token)
      assert.equal(denied.headers.has('set-cookie'), false)
    }
    await request(enter, browser, { pin: '123456' }, 503, 'offline')
  }
  const result = await (await request('/api/admin/pin', admin)).json()
  assert.ok(result && typeof result === 'object' && 'pin' in result)
  const { pin } = result
  assert.ok(typeof pin === 'string' && /^[0-9]{6}$/.test(pin))
  const wrong = { pin: pin === '000000' ? '111111' : '000000' }
  for (let i = 0; i < 4; i++) await request(enter, browser, wrong, 403)
  await request(enter, browser, wrong, 429)
  const reload = await request(enter, browser, {}, 429)
  const retryAfter = Number(reload.headers.get('retry-after'))
  assert.ok(retryAfter > 0 && retryAfter <= 300)
  assert.deepEqual(await reload.json(), { code: 'PIN_BLOCKED', retryAfter })
  await request(enter, browser, { pin }, 429)
  // 同じブラウザでも検証済みの接続元が変われば別枠。未検証のヘッダーは無視する。
  async function pinStatus(secret: string) {
    const response = await fetch(origin + '/api/venue/session', {
      headers: { cookie: browser, 'x-origin-secret': secret, 'cf-connecting-ip': '192.0.2.5' },
    })
    assert.equal(response.status, 200)
    return (await response.json() as { retryAfter?: number }).retryAfter
  }
  assert.ok(await pinStatus('invalid'))
  assert.equal(await pinStatus('test-origin'), undefined)
  const participant = cookieOf(await request(enter, '', { pin }), 'cp_lt_venue=')
  const otherParticipant = cookieOf(await request(enter, '', { pin }), 'cp_lt_venue=')
  await request(enter, participant, {}, 200, '')
  const audience = new WebSocket(origin.replace('http:', 'ws:') + '/ws/participant', {
    headers: { origin, cookie: otherParticipant },
  })
  const notices: string[] = []
  audience.onmessage = event => notices.push(JSON.parse(String(event.data)).type)
  await waitFor(audience, 'open')
  const first = presenter(participant)
  const accepted = JSON.parse((await waitFor(first, 'message')).data)
  assert.equal(accepted.type, 'player.accepted')
  assert.equal((await waitFor(presenter(participant), 'close')).code, 4001)
  await request(comments, participant, { text: '  ' }, 400)
  await request(comments, participant, { text: 'あ'.repeat(26) }, 400)
  const received = waitFor(first, 'message')
  const posted = await request(comments, participant, { text: '😀'.repeat(25) }, 201)
  const saved = await posted.json()
  assert.deepEqual(JSON.parse((await received).data).comment, saved)
  const other = await request(comments, otherParticipant, { text: '同じIPの別端末' }, 201)
  await request(comments, participant, { text: '連投' }, 429)
  await request(comments, otherParticipant, { text: '連投' }, 429)
  first.close(3001)
  await waitFor(first, 'close')
  const resumed = presenter(participant, accepted.token)
  assert.equal(JSON.parse((await waitFor(resumed, 'message')).data).type, 'player.accepted')
  const kicked = waitFor(resumed, 'close')
  await request('/api/admin/presenter/kick', admin, {})
  assert.equal((await kicked).code, 4005)
  const next = presenter(participant)
  await waitFor(next, 'message')
  const revoked = waitFor(next, 'close')
  const audienceRevoked = waitFor(audience, 'close')
  await request('/api/admin/pin/regenerate', admin, { revision: 1 })
  assert.equal((await revoked).code, 4003)
  assert.equal((await audienceRevoked).code, 4003)
  assert.deepEqual(notices, ['venue.reauth'])
  await request(comments, participant, undefined, 403)
  await request(venue, admin, { revision: 2, pinEnabled: false })
  if (enabled) await request(enter, '', {}, 403, '')
  const freeEntry = cookieOf(await request(enter, '', {}), 'cp_lt_venue=')
  assert.deepEqual(await (await request(comments, freeEntry)).json(), [saved, await other.json()])
  await request(venue, admin, { revision: 3, pinEnabled: true })
  await request(comments, freeEntry, undefined, 403)
  await request(venue, admin, { revision: 4, isOpen: false, pinEnabled: false })
  await request(enter, '', {}, 403)
  await request(venue, admin, { revision: 5, isOpen: true })
  const reopened = cookieOf(await request(enter, '', {}), 'cp_lt_venue=')
  assert.deepEqual(await (await request(comments, reopened)).json(), [])
  const offline = presenter(reopened)
  const { token } = JSON.parse((await waitFor(offline, 'message')).data)
  offline.close(3001)
  await waitFor(offline, 'close')
  assert.equal((await waitFor(presenter(reopened), 'close')).code, 4001)
  const last = presenter(reopened, token)
  await waitFor(last, 'message')
  const ended = waitFor(last, 'close')
  await request(venue, admin, { revision: 6, isOpen: false })
  assert.equal((await ended).code, 4004)
  await request(comments, reopened, undefined, 403)
})
