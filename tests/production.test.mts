import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempDisposableSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, vi } from 'vitest'
import type { AdminStats, AdminVenue, CoHostPin, SocketMessage, VenueSessionStatus } from '../packages/shared/src/index.ts'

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
test.for([
  { enabled: false, otlpFailure: 'none' },
  { enabled: true, otlpFailure: 'none' },
  { enabled: false, otlpFailure: 'sdk' },
  { enabled: false, otlpFailure: 'worker' },
  { enabled: false, otlpFailure: 'unavailable' },
])('本番の画面配信・入場・登壇・コメント・権限失効（%j）', { timeout: 60000 }, async ({ enabled, otlpFailure }, t) => {
  const listener = createServer().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const address = listener.address()
  assert.ok(address && typeof address !== 'string')
  listener.close()
  await once(listener, 'close')

  const origin = 'http://127.0.0.1:' + address.port
  const clientRequestId = '55555555-5555-4555-8555-555555555555'
  const dir = mkdtempDisposableSync(join(tmpdir(), 'cp-lt-'))
  const password = randomBytes(24).toString('hex')
  const preload = new URL('./mock-siteverify.mjs', import.meta.url).href
  const authSecret = randomBytes(32).toString('hex')
  const encryptionKey = randomBytes(32).toString('hex')
  let logs = ''
  const failSdk = 'data:text/javascript,' + encodeURIComponent(`
    import { registerHooks } from 'node:module'
    registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier === '@opentelemetry/sdk-logs') throw new Error('SYNTHETIC_SDK_FAILURE_SECRET')
        return nextResolve(specifier, context)
      }
    })
  `)
  const failWorker = new URL('../tools/otel/validation/worker-failure.mjs', import.meta.url).href
  let collectorPort = 4318
  if (otlpFailure === 'unavailable') {
    const collector = createServer().listen(0, '127.0.0.1')
    await once(collector, 'listening')
    const collectorAddress = collector.address()
    assert.ok(collectorAddress && typeof collectorAddress !== 'string')
    collectorPort = collectorAddress.port
    collector.close()
    await once(collector, 'close')
  }
  const start = () => spawn(process.execPath, [
    '--import', preload,
    ...(otlpFailure === 'sdk' ? ['--import', failSdk] : []),
    ...(otlpFailure === 'worker' ? ['--import', failWorker] : []),
    '.output/server/index.mjs',
  ], {
    cwd: new URL('../apps/server/', import.meta.url),
    windowsHide: true,
    env: {
      ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(address.port),
      TURNSTILE_ENABLED: String(enabled), TURNSTILE_SITE_KEY: 'site', TURNSTILE_SECRET_KEY: 'secret',
      ADMIN_USERNAME: 'tester', ADMIN_PASSWORD: password,
      CLOUDFLARE_ORIGIN_SECRET: 'test-origin',
      DATABASE_URL: 'file:' + join(dir.path, 'test.sqlite'),
      BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: authSecret,
      VENUE_ENCRYPTION_KEY: encryptionKey,
      OTEL_LOGS_EXPORTER: otlpFailure === 'none' ? 'none' : 'otlp',
      LOG_LEVEL: 'debug',
      OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: `http://127.0.0.1:${collectorPort}/v1/logs`,
      OTEL_EXPORTER_OTLP_LOGS_PROTOCOL: 'http/protobuf',
    },
  })
  let server = start()
  async function stop() {
    if (server.exitCode === null && server.signalCode === null) {
      const exited = once(server, 'exit')
      server.kill()
      await exited
    }
  }
  t.onTestFinished(async () => {
    await stop()
    dir.remove()
  })
  async function ready() {
    server.stderr.pipe(process.stderr)
    for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => { logs += chunk })
    await vi.waitFor(async () => {
      const response = await fetch(origin + '/api/health', { signal: AbortSignal.timeout(1000) })
      assert.deepEqual(await response.json(), { status: 'ok' })
    }, { timeout: 10000, interval: 100 })
  }
  await ready()
  if (otlpFailure === 'sdk') {
    await vi.waitFor(() => assert.match(logs, /"event":"otlp.initialization.failed","reason":"initialization_failed"/))
    assert.doesNotMatch(logs, /SYNTHETIC_SDK_FAILURE_SECRET/)
  }
  if (otlpFailure === 'worker') {
    await vi.waitFor(() => assert.match(logs, /"event":"otlp.buffer.state","state":"worker_stopped"/))
  }
  if (otlpFailure === 'unavailable') {
    await vi.waitFor(() => assert.match(logs, /"event":"otlp.buffer.state","state":"export_failed"/), { timeout: 5000 })
  }

  async function prepareLogin(): Promise<string> {
    const response = await fetch(origin + '/api/operator/prepare', { method: 'POST', headers: { origin } })
    assert.equal(response.status, 200)
    return cookieOf(response, 'cp_lt_login=')
  }

  async function request(path: string, cookie = '', body?: object, status = 200, token?: string, clientIp?: string) {
    const action = path === '/api/auth/sign-in/username' ? 'admin_login'
      : path === '/api/cohost/login' ? 'cohost_login'
      : path === '/api/operator/link' && body && 'kind' in body ? 'operator_' + body.kind
      : path === '/api/venue/enter' ? 'room_entry' : ''
    if ((action === 'admin_login' || action === 'cohost_login') && !cookie.includes('cp_lt_login=')) {
      cookie = [cookie, await prepareLogin()].filter(Boolean).join('; ')
    }
    const headers = new Headers({ origin, cookie, 'content-type': 'application/json', 'x-request-id': clientRequestId, 'request-id': clientRequestId })
    if (clientIp) {
      headers.set('x-origin-secret', 'test-origin')
      headers.set('cf-connecting-ip', clientIp)
    }
    if (enabled && action && token !== '') headers.set('x-turnstile-token', token ?? action)
    const response = await fetch(origin + path, {
      method: body ? (path === '/api/admin/venue' || path === '/api/admin/comments' ? 'PATCH' : 'POST') : 'GET',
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
  function presenter(cookie: string, token?: string, nextToken = token && randomBytes(32).toString('base64url')) {
    const socket = new WebSocket(origin.replace('http:', 'ws:') + '/ws/presenter', {
      headers: { origin, cookie },
    })
    socket.onopen = () => socket.send(JSON.stringify({ type: 'player.join', token, nextToken }))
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
  assert.equal((await waitFor(presenter(otherParticipant, accepted.token), 'close')).code, 4006)
  const replaced = waitFor(first, 'close')
  const nextToken = randomBytes(32).toString('base64url')
  const replacementPresenter = presenter(participant, accepted.token, nextToken)
  assert.deepEqual(JSON.parse((await waitFor(replacementPresenter, 'message')).data), {
    type: 'player.accepted', token: nextToken, commentsPaused: false,
  })
  assert.equal((await replaced).code, 4007)
  assert.equal((await waitFor(presenter(participant, accepted.token), 'close')).code, 4006)
  const replacementClosed = waitFor(replacementPresenter, 'close')
  const retriedPresenter = presenter(participant, accepted.token, nextToken)
  assert.deepEqual(JSON.parse((await waitFor(retriedPresenter, 'message')).data), {
    type: 'player.accepted', token: nextToken, commentsPaused: false,
  })
  assert.equal((await replacementClosed).code, 4007)
  await request(comments, participant, { text: '  ' }, 400)
  await request(comments, participant, { text: 'あ'.repeat(26) }, 400)
  const received = waitFor(retriedPresenter, 'message')
  const posted = await request(comments, participant, { text: '😀'.repeat(25) }, 201)
  const saved = await posted.json()
  assert.deepEqual(JSON.parse((await received).data).comment, saved)
  const other = await request(comments, otherParticipant, { text: '同じIPの別端末' }, 201)
  await request(comments, participant, { text: '連投' }, 429)
  await request(comments, otherParticipant, { text: '連投' }, 429)
  retriedPresenter.close(3001)
  await waitFor(retriedPresenter, 'close')
  const resumed = presenter(participant, nextToken)
  const resumedClaim = JSON.parse((await waitFor(resumed, 'message')).data)
  assert.equal(resumedClaim.type, 'player.accepted')
  const kicked = waitFor(resumed, 'close')
  await request('/api/admin/presenter/kick', admin, {})
  assert.equal((await kicked).code, 4005)
  assert.equal((await waitFor(presenter(participant, resumedClaim.token), 'close')).code, 4005)
  const next = presenter(participant)
  await waitFor(next, 'message')
  const revoked = waitFor(next, 'close')
  const audienceRevoked = waitFor(audience, 'close')
  await request('/api/admin/pin/regenerate', admin, { revision: 1 })
  assert.equal((await revoked).code, 4003)
  assert.equal((await audienceRevoked).code, 4003)
  assert.deepEqual(notices, ['venue.updated', 'venue.reauth'])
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

  const manage = '/api/admin/cohost'
  const signIn = '/api/cohost/login'
  const stats = '/api/admin/stats'
  async function assertRole(role: string, cookie = '') {
    const response = await request('/api/auth/role', cookie)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await response.json(), { role })
  }
  await assertRole('guest')
  await assertRole('guest', 'better-auth.session_token=bad.signature; cp_lt_cohost=invalid')
  await assertRole('admin', admin)
  await request(stats, participant, undefined, 401)
  const generate = async (revision: number, hours: number | 'untilClose' | null) =>
    (await request(manage, admin, { revision, hours })).json() as Promise<CoHostPin>
  await request(manage, admin, { revision: 7, hours: 'untilClose' }, 409)
  await request(manage, admin, { revision: 7, hours: 2 }, 400)
  const adminStats = async () => (await request(stats, admin)).json() as Promise<AdminStats>
  const issued = await generate(7, 1)
  const timed = await adminStats()
  assert.equal(timed.coHostExpiresAt, issued.expiresAt)
  assert.ok(issued.pin)
  assert.equal(JSON.stringify(timed).includes(issued.pin), false)
  assert.match(issued.pin, /^[A-HJ-NP-Z2-9]{12}$/)
  await request(manage, admin, { revision: 7, hours: null }, 409)
  const credentials = { pin: issued.pin.toLowerCase() }
  await request(signIn, admin, credentials, 409)
  if (enabled) await request(signIn, '', credentials, 403, 'admin_login')
  const untrusted = await fetch(origin + signIn, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(credentials),
  })
  assert.equal(untrusted.status, 403)
  // 同一ブラウザの二つのタブから、互いの応答を受け取る前にログインする。
  const ticket = await prepareLogin()
  const sameTab = await request('/api/operator/prepare', ticket, {})
  assert.equal(sameTab.headers.has('set-cookie'), false)
  await request(signIn, ticket, { pin: 'invalid' }, 401)
  const simultaneous = (path: string, body: object, action: string) => fetch(origin + path, {
    method: 'POST', body: JSON.stringify(body),
    headers: { origin, cookie: ticket, 'content-type': 'application/json', 'x-turnstile-token': action },
  })
  const results = await Promise.all([
    simultaneous('/api/auth/sign-in/username', { username: 'tester', password }, 'admin_login'),
    simultaneous(signIn, credentials, 'cohost_login'),
  ])
  assert.equal(results.filter(response => response.ok).length, 1)
  const winner = results.find(response => response.ok)!
  const loser = results.find(response => !response.ok)!
  assert.ok([409, 428].includes(loser.status))
  assert.equal(loser.headers.has('set-cookie'), false)
  const wonAdmin = winner === results[0]
  const winnerCookie = cookieOf(winner, wonAdmin ? 'better-auth.session_token=' : 'cp_lt_cohost=')
  const check = await request(stats, winnerCookie)
  assert.equal((await check.json() as AdminStats).role, wonAdmin ? 'admin' : 'cohost')
  await request(signIn, ticket, credentials, 428)
  await request('/api/auth/sign-in/username', ticket, { username: 'tester', password }, 428)
  const winnerSocket = new WebSocket(origin.replace('http:', 'ws:') + '/ws/admin', {
    headers: { origin, cookie: winnerCookie },
  })
  await waitFor(winnerSocket, 'message')
  const disconnected = waitFor(winnerSocket, 'close')
  await request(wonAdmin ? '/api/auth/sign-out' : '/api/cohost/logout', winnerCookie, {})
  assert.equal((await disconnected).code, 4003)
  await request(stats, winnerCookie, undefined, 401)
  const hostLogin = async () => {
    const response = await request(signIn, '', credentials)
    // テストではCookieを手動で転送するため、HTTPでブラウザが拒否する属性も確認する。
    for (const name of ['cp_lt_host_browser', 'cp_lt_cohost']) {
      const cookie = response.headers.getSetCookie().find(value => value.startsWith(name + '='))
      assert.ok(cookie, name)
      const attributes = cookie.split(';').slice(1).map(value => value.trim().toLowerCase())
      assert.equal(attributes.includes('secure'), false, name)
      assert.ok(attributes.includes('httponly'), name)
      assert.ok(attributes.includes('samesite=lax'), name)
    }
    return cookieOf(response, 'cp_lt_cohost=')
  }
  const host = await hostLogin()
  const beforeRestart = await prepareLogin()
  await stop()
  server = start()
  await ready()
  await request(signIn, beforeRestart, credentials, 428)
  await request(stats, host)
  assert.deepEqual(await (await request(manage, admin)).json(), issued)
  const otherHost = await hostLogin()
  await request('/api/auth/sign-in/username', host, { username: 'tester', password }, 409)
  await request(stats, admin + '; ' + host, undefined, 409)
  await assertRole('cohost', host)
  await assertRole('conflict', admin + '; ' + host)
  await request(manage, host, undefined, 403)
  await request(manage, host, { revision: 8, hours: null }, 403)
  await request('/api/admin/pin/regenerate', host, { revision: 8 }, 403)
  await request(venue, host, { revision: 8, isOpen: true, pinEnabled: true }, 403)
  await request(venue, host, { revision: 8, isOpen: true })
  await request('/api/admin/pin', host)
  await request(venue, admin, { revision: 9, pinEnabled: true })
  // 投稿・登壇画面は入場前に requiresPin を見て自動入場するか決める。
  const entryStatus = async (cookie: string) =>
    (await request('/api/venue/session', cookie)).json() as Promise<VenueSessionStatus>
  assert.equal((await entryStatus('')).requiresPin, true)
  assert.equal((await entryStatus(admin)).requiresPin, false)
  const beforeEntry = await entryStatus(host)
  assert.equal(beforeEntry.requiresPin, false)
  assert.equal(beforeEntry.admitted, false)
  if (enabled) await request(enter, host, {}, 403, '')
  const admitted = cookieOf(await request(enter, host, {}), 'cp_lt_venue=')
  assert.equal((await entryStatus(host + '; ' + admitted)).admitted, true)
  const connect = (cookie: string) => new WebSocket(origin.replace('http:', 'ws:') + '/ws/admin', {
    headers: { origin, cookie },
  })
  const operators = '/api/admin/operators'
  await request(stats, '', undefined, 401)
  assert.equal((await adminStats()).identity?.id, 'admin')
  const link = '/api/operator/link'
  const account = '/api/admin/account'
  const loginPath = '/api/auth/sign-in/username'
  const operatorSecrets: string[] = []
  const issueToken = async (action: string, id?: string) => {
    const result = await (await request(operators, admin, { action, id })).json() as { path: string }
    const token = result.path.split('#token=')[1]
    assert.match(token, /^[\w-]{43}$/)
    assert.ok(!logs.includes(token))
    operatorSecrets.push(token)
    return token
  }
  await request(operators, host, { action: 'list' }, 403)
  await request(account, host, { action: 'others' }, 403)
  await request(account, admin, { action: 'name', name: '変更不可' }, 403)
  await request('/api/auth/admin/list-users', admin, undefined, 404)
  const invitation = await issueToken('invite')
  const registration = { token: invitation, kind: 'register', check: false, username: 'Example', name: '運営担当', password, confirm: password }
  await request(link, admin, registration, 409)
  await request(link, '', { ...registration, check: true })
  const attempts = await Promise.all([1, 2].map(() => fetch(origin + link, {
    method: 'POST', headers: { origin, 'content-type': 'application/json', 'x-turnstile-token': 'operator_register' },
    body: JSON.stringify(registration),
  })))
  assert.deepEqual(attempts.map(response => response.status).sort(), [200, 410])
  await request(link, '', registration, 410)
  const invites = await Promise.all(Array.from({ length: 10 }, () => issueToken('invite')))
  await request(operators, admin, { action: 'invite' }, 409)
  await request(operators, admin, { action: 'revoke' })
  await request(link, '', { token: invites[0], kind: 'register', check: true }, 410)
  const failedIssue = new DatabaseSync(join(dir.path, 'test.sqlite'))
  try {
    failedIssue.exec("CREATE TRIGGER reject_invitation BEFORE INSERT ON operatorInvitation BEGIN SELECT RAISE(ABORT, 'test audit issue failure'); END")
    await request(operators, admin, { action: 'invite' }, 500)
  } finally {
    failedIssue.exec('DROP TRIGGER IF EXISTS reject_invitation')
    failedIssue.close()
  }
  await request(operators, admin, { action: 'restore', id: '11111111-1111-4111-8111-111111111111' }, 404)
  await request(loginPath, '', { username: 'example', password: 'wrong-password-secret' }, 401, undefined, '192.0.2.200')
  const signInOperator = (value: string, clientIp?: string) => request(loginPath, '', {
    username: 'example', password: value,
  }, 200, undefined, clientIp)
  const operatorLogin = async (value: string, clientIp?: string) =>
    cookieOf(await signInOperator(value, clientIp), 'better-auth.session_token=')
  const otherSession = await operatorLogin(password)
  const opLogin = await signInOperator(password)
  const op = cookieOf(opLogin, 'better-auth.session_token=')
  const { user } = await opLogin.json() as { user: { id: string } }
  const opStats = await (await request(stats, op)).json() as AdminStats
  await assertRole('operator', op)
  await assertRole('conflict', op + '; ' + host)
  assert.equal(opStats.role, 'operator')
  assert.equal(opStats.identity?.name, '運営担当')
  assert.equal(opStats.identity?.id, user.id)
  await request('/api/admin/comments', op, { accessVersion: opStats.venue.accessVersion, paused: true }, 403)
  await request('/api/admin/comments/clear', op, { accessVersion: opStats.venue.accessVersion }, 403)
  const id = opStats.identity!.id
  const sessions = '/api/admin/sessions'
  type SessionItem = { id: string; current: boolean }
  const ownSessions = await (await request(sessions, op, { action: 'list' })).json() as SessionItem[]
  assert.equal(ownSessions.length, 2)
  assert.equal(ownSessions[0].current, true)
  assert.ok(ownSessions.every((row: object) => !('token' in row) && !('userAgent' in row)))
  await request(sessions, op, { action: 'revoke', id: ownSessions[0].id }, 403)
  await request(sessions, op, { action: 'list', userId: id }, 403)
  await request(sessions, host, { action: 'list' }, 403)
  await request(sessions, admin, { action: 'revoke', id: ownSessions[1].id }, 404)
  const managed = await (await request(sessions, admin, { action: 'list', userId: id })).json() as SessionItem[]
  assert.equal(managed.length, 2)
  assert.ok(managed.every((row: { current: boolean }) => !row.current))
  const listing = await (await request(operators, admin, { action: 'list', query: 'EXAM', state: 'active', requestId: clientRequestId })).text()
  const searchById = async (query: string, state = 'active') => {
    const response = await request(operators, admin, { action: 'list', query, state })
    const result = await response.json() as { users: { id: string }[] }
    return result.users.map(user => user.id)
  }
  assert.deepEqual(await searchById(` ${id.toUpperCase()} `), [id])
  assert.deepEqual(await searchById(id, 'banned'), [])
  assert.deepEqual(await searchById(id.slice(0, 8)), [])
  assert.equal(JSON.parse(listing).users.length, 1)
  assert.ok(!listing.includes('tokenHash') && !listing.includes('@cp-lt.invalid'))
  await request(operators, op, { action: 'list' }, 403)
  await request(loginPath, op, { username: 'tester', password }, 409)
  await request(manage, op)
  await request(account, op, { action: 'name', name: '担当者' })
  const old = await issueToken('reset', id)
  const changedPassword = password + '!'
  await request(account, op, { action: 'password', current: password, password: changedPassword, confirm: changedPassword })
  await request(stats, otherSession, undefined, 401)
  await request(link, '', { token: old, kind: 'reset', check: true }, 410)
  const pass = cookieOf(await request(enter, op, {}), 'cp_lt_venue=')
  const socket = connect(op)
  await waitFor(socket, 'message')
  const dependent = presenter(pass)
  await waitFor(dependent, 'message')
  const closedAdmin = waitFor(socket, 'close')
  const closedPlayer = waitFor(dependent, 'close')
  await request(operators, admin, { action: 'ban', id })
  assert.equal((await closedAdmin).code, 4003)
  assert.equal((await closedPlayer).code, 4003)
  await request(stats, op, undefined, 401)
  await request(comments, pass, undefined, 403)
  await request(comments, admitted)
  await request(operators, admin, { action: 'reset', id }, 409)
  await request(operators, admin, { action: 'restore', id })
  const restored = await operatorLogin(changedPassword)
  const stale = await issueToken('reset', id)
  const fresh = await issueToken('reset', id)
  await request(link, '', { token: stale, kind: 'reset', check: true }, 410)
  await request(link, '', { token: fresh, kind: 'reset', check: false, password, confirm: password })
  await request(stats, restored, undefined, 401)
  async function connectOperator(clientIp: string) {
    const cookie = await operatorLogin(password, clientIp)
    const rows = await (await request(sessions, cookie, { action: 'list' })).json() as SessionItem[]
    const entry = cookieOf(await request(enter, cookie, {}), 'cp_lt_venue=')
    const management = connect(cookie)
    const participant = new WebSocket(origin.replace('http:', 'ws:') + '/ws/participant', {
      headers: { origin, cookie: entry },
    })
    t.onTestFinished(() => { management.close(); participant.close() })
    await Promise.all([waitFor(management, 'message'), waitFor(participant, 'open')])
    return { cookie, entry, management, participant, sessionId: rows[0].id }
  }
  const a = await connectOperator('192.0.2.21')
  const b = await connectOperator('192.0.2.22')
  const c = await connectOperator('192.0.2.23')
  const disconnectedSockets = Promise.all([waitFor(b.management, 'close'), waitFor(b.participant, 'close')])
  await request(sessions, admin, { action: 'revoke', userId: id, id: b.sessionId })
  assert.deepEqual((await disconnectedSockets).map(event => event.code), [4003, 4003])
  await request(stats, b.cookie, undefined, 401)
  await request(comments, b.entry, undefined, 403)
  for (const survivor of [a, c]) {
    await request(stats, survivor.cookie)
    await request(comments, survivor.entry)
    assert.equal(survivor.management.readyState, WebSocket.OPEN)
    assert.equal(survivor.participant.readyState, WebSocket.OPEN)
    survivor.management.close()
    survivor.participant.close()
  }
  await request(account, a.cookie, { action: 'others' })
  await request('/api/auth/sign-out', a.cookie, {})
  await assertRole('guest', a.cookie)
  const expiring = await operatorLogin(password, '192.0.2.24')
  const expiringSession = (await (await request(sessions, expiring, { action: 'list' })).json() as SessionItem[])[0]
  const expiryDb = new DatabaseSync(join(dir.path, 'test.sqlite'))
  try {
    assert.equal(expiryDb.prepare('UPDATE session SET expires_at = ? WHERE id = ?')
      .run(Date.now() - 1000, expiringSession.id).changes, 1)
  } finally {
    expiryDb.close()
  }
  await assertRole('guest', expiring)
  await request(stats, expiring, undefined, 401)
  const cancelledReset = await issueToken('reset', id)
  await request(operators, admin, { action: 'cancel', id })
  await request(link, '', { token: cancelledReset, kind: 'reset', check: false, password, confirm: password }, 410)
  await request(operators, admin, { action: 'sessions', id })
  await request(stats, admin)
  await request(operators, admin, { action: 'delete', id, username: 'other' }, 400)
  await request(operators, admin, { action: 'delete', id, username: 'Example' })
  const auditRecords = () => logs.split('\n').flatMap(line => {
    try { return [JSON.parse(line) as Record<string, unknown>] } catch { return [] }
  })
  const completedOperations = ['operator.list', 'invitation.issue', 'invitation.revoke', 'operator.create', 'operator.suspend', 'operator.restore', 'operator.delete', 'password_reset.issue', 'password_reset.revoke', 'password_reset.complete', 'account.name.update', 'account.password.update', 'session.list']
  await vi.waitFor(() => {
    for (const operation of completedOperations) assert.ok(auditRecords().some(record => record.event === 'admin.action.completed' && record.operation === operation), operation)
    assert.ok(auditRecords().some(record => record.event === 'auth.logout.succeeded' && record.actorId === id))
  })
  const records = auditRecords()
  const requestUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  const httpEvents = new Set(['admin.action.completed', 'admin.action.rejected', 'admin.action.failed', 'authz.access.denied', 'session.revoked', 'session.revoke.failed', 'auth.logout.succeeded', 'origin.rejected', 'rate_limit.blocked', 'turnstile.verification.rejected', 'turnstile.unavailable', 'venue.updated', 'cohost.changed', 'cohost.login', 'cohost.logout', 'comments.cleared', 'comments.acceptance_updated', 'player.kicked'])
  for (const record of records) {
    // auth.login.rejectedはBA由来のみIDなし、CP-LT補完（cohost.login）だけtransport=httpでrequestIdを持つ。
    const httpOrigin = httpEvents.has(String(record.event)) || (String(record.event) === 'auth.login.rejected' && record.transport === 'http')
    if (httpOrigin && record.aggregated !== true) {
      assert.match(String(record.requestId), requestUuid, String(record.event))
    } else {
      assert.equal(record.requestId, undefined, String(record.event))
    }
    assert.notEqual(record.requestId, clientRequestId)
  }
  const completedIds = records.filter(record => record.event === 'admin.action.completed').map(record => record.requestId)
  assert.equal(new Set(completedIds).size, completedIds.length, '異なるHTTPリクエストでrequestIdを共有しない')
  const matches = (event: string, operation: string) => records.filter(record => record.event === event && record.operation === operation)
  for (const operation of completedOperations.filter(operation => !['invitation.issue', 'password_reset.issue'].includes(operation))) {
    assert.equal(matches('admin.action.completed', operation).length, operation === 'operator.list' ? 4 : 1, operation)
  }
  assert.equal(matches('admin.action.completed', 'invitation.issue').length, 11)
  assert.equal(matches('admin.action.failed', 'invitation.issue').length, 1)
  for (const operation of ['operator.suspend', 'operator.restore', 'operator.delete', 'password_reset.issue', 'password_reset.revoke', 'session.list']) {
    assert.ok(matches('admin.action.completed', operation).some(record => record.actorId === 'admin' && record.actorRole === 'admin' && record.targetUserId === id), operation)
  }
  for (const operation of ['operator.create', 'password_reset.complete']) {
    const record = matches('admin.action.completed', operation)[0]
    assert.equal(record.actorId, undefined)
    assert.equal(record.actorRole, undefined)
    assert.equal(record.targetUserId, undefined)
  }
  for (const [operation, scope] of [['session.revoke', 'single'], ['session.revoke_all', 'all'], ['session.revoke_others', 'others']]) {
    assert.equal(matches('session.revoked', operation).length, 1)
    assert.equal(matches('session.revoked', operation)[0].scope, scope)
  }
  assert.ok(records.some(record => record.event === 'auth.login.succeeded' && record.actorId === id && record.actorRole === 'operator'))
  assert.ok(records.some(record => record.event === 'auth.login.rejected' && record.reason === 'invalid_credential' && record.actorId === undefined))
  assert.ok(records.some(record => record.event === 'authz.access.denied' && record.actorRole === 'cohost' && record.actorId === undefined))
  assert.ok(matches('admin.action.rejected', 'operator.restore').some(record => record.reason === 'not_found' && record.targetUserId === undefined))
  assert.ok(matches('admin.action.rejected', 'operator.delete').some(record => record.reason === 'invalid_state' && record.targetUserId === id))
  for (const value of [...operatorSecrets, password, changedPassword, 'wrong-password-secret', ...ownSessions.map(row => row.id), a.sessionId, b.sessionId, c.sessionId, '運営担当']) {
    assert.equal(logs.includes(value), false, '運営者監査ログへの秘密情報混入')
  }
  const firstHostSocket = connect(host)
  await waitFor(firstHostSocket, 'message')
  const second = connect(otherHost)
  await waitFor(second, 'message')
  const snapshot = await (await request(stats, host)).json() as AdminStats
  assert.equal(snapshot.role, 'cohost')
  assert.equal(snapshot.identity, undefined)
  assert.equal('coHostExpiresAt' in snapshot, false)
  assert.equal(snapshot.connections.cohost, 2)
  const hostMessages: string[] = []
  second.addEventListener('message', event => hostMessages.push(JSON.parse(event.data).type))
  const player = presenter(admitted)
  await waitFor(player, 'message')
  const delivered = waitFor(player, 'message')
  await request(comments, admitted, { text: '共同ホスト配信確認' }, 201)
  assert.equal(JSON.parse((await delivered).data).type, 'comment.created')
  const hostKick = waitFor(player, 'close')
  await request('/api/admin/presenter/kick', host, {})
  assert.equal((await hostKick).code, 4005)
  const signedOut = waitFor(firstHostSocket, 'close')
  await request('/api/cohost/logout', host, {})
  assert.equal((await signedOut).code, 4003)
  await request(stats, host, undefined, 401)
  await request(venue, otherHost, { revision: 10, isOpen: false })
  await request(venue, otherHost, { revision: 11, isOpen: true })
  await request(comments, admitted, undefined, 403)
  const exemptEntry = cookieOf(await request(enter, otherHost, {}), 'cp_lt_venue=')
  const adminSocket = connect(admin)
  let latestStats: AdminStats | undefined
  adminSocket.addEventListener('message', event => {
    const message = JSON.parse(event.data)
    if (message.type === 'admin.stats') latestStats = message.stats
  })
  await waitFor(adminSocket, 'open')
  const hostsRevoked = waitFor(second, 'close')
  const replacement = await generate(12, 6)
  await vi.waitFor(() => assert.equal(latestStats?.coHostExpiresAt, replacement.expiresAt))
  assert.ok(replacement.pin)
  assert.equal(JSON.stringify(latestStats).includes(replacement.pin), false)
  adminSocket.close()
  assert.notEqual(replacement.pin, issued.pin)
  assert.equal((await hostsRevoked).code, 4003)
  assert.ok(hostMessages.includes('admin.stats'))
  assert.ok(!hostMessages.includes('comment.created'))
  await request(stats, otherHost, undefined, 401)
  assert.equal((await entryStatus(otherHost)).requiresPin, true)
  await request(comments, exemptEntry, undefined, 403)
  await request(signIn, '', credentials, 401)
  const current = cookieOf(await request(signIn, '', { pin: replacement.pin }), 'cp_lt_cohost=')
  const third = connect(current)
  await waitFor(third, 'message')
  const removed = waitFor(third, 'close')
  assert.equal((await generate(13, null)).pin, null)
  assert.equal((await removed).code, 4003)
  await request(stats, current, undefined, 401)
  await request(comments, exemptEntry, undefined, 403)
  assert.equal((await adminStats()).coHostExpiresAt, null)
  const limited = await generate(14, 'untilClose')
  assert.equal((await adminStats()).coHostExpiresAt, 'untilClose')
  assert.ok(limited.pin)
  assert.equal(limited.expiresAt, null)
  const limitedLogin = { pin: limited.pin }
  const limitedHost = cookieOf(await request(signIn, '', limitedLogin), 'cp_lt_cohost=')
  const limitedSocket = connect(limitedHost)
  await waitFor(limitedSocket, 'message')
  const finished = waitFor(limitedSocket, 'close')
  await request(venue, limitedHost, { revision: 15, isOpen: false })
  assert.equal((await finished).code, 4003)
  assert.equal((await adminStats()).coHostExpiresAt, null)
  assert.deepEqual(await (await request(manage, admin)).json(), { revision: 16, pin: null, expiresAt: null })
  await request(venue, admin, { revision: 16, isOpen: true })
  await request(stats, limitedHost, undefined, 401)
  await request(signIn, '', limitedLogin, 401)
  // ブラウザCookieを共有せず、同一IPの失敗を合算する。
  for (let n = 2; n <= 50; n++) await request(signIn, '', credentials, n === 50 ? 429 : 401)
  await request(venue, admin, { revision: 17, isOpen: false })
  await request(signIn, '', credentials, 429)

  const pause = '/api/admin/comments'
  const clear = '/api/admin/comments/clear'
  const venueState = async () => (await request(venue, admin)).json() as Promise<AdminVenue>
  const beforeEmergency = await venueState()
  await request(pause, admin, { accessVersion: beforeEmergency.accessVersion, paused: true }, 409)
  await request(clear, admin, { accessVersion: beforeEmergency.accessVersion }, 409)
  const open = await (await request(venue, admin, { revision: beforeEmergency.revision, isOpen: true, pinEnabled: false })).json() as AdminVenue
  const { accessVersion } = open
  const emergencyPin = await generate(open.revision, 6)
  const emergencyHost = cookieOf(await request(signIn, '', { pin: emergencyPin.pin }, 200, undefined, '192.0.2.68'), 'cp_lt_cohost=')
  const guest = cookieOf(await request(enter, '', {}), 'cp_lt_venue=')
  const adminEntry = admin + '; ' + cookieOf(await request(enter, admin, {}), 'cp_lt_venue=')
  const hostEntry = emergencyHost + '; ' + cookieOf(await request(enter, emergencyHost, {}), 'cp_lt_venue=')
  for (const cookie of [guest, limitedHost]) {
    await request(pause, cookie, { accessVersion, paused: true }, 401)
    await request(clear, cookie, { accessVersion }, 401)
  }

  const projection = presenter(guest)
  const participantSocket = new WebSocket(origin.replace('http:', 'ws:') + '/ws/participant', { headers: { origin, cookie: guest } })
  function collect(socket: WebSocket) {
    const messages: SocketMessage[] = []
    socket.addEventListener('message', event => messages.push(JSON.parse(String(event.data))))
    t.onTestFinished(() => socket.close())
    return messages
  }
  const projected = collect(projection)
  const audienceUpdates = collect(participantSocket)
  await vi.waitFor(() => {
    assert.equal(projected[0]?.type, 'player.accepted')
    assert.deepEqual(audienceUpdates[0], { type: 'venue.updated', isOpen: true, pinEnabled: false, commentsPaused: false })
  })
  await request(comments, guest, { text: '停止直前' }, 201)
  const paused = await (await request(pause, emergencyHost, { accessVersion, paused: true })).json() as AdminVenue
  assert.equal(paused.commentsPaused, true)
  const retry = await (await request(pause, admin, { accessVersion, paused: true })).json() as AdminVenue
  assert.equal(retry.revision, paused.revision)
  const freshGuest = cookieOf(await request(enter, '', {}), 'cp_lt_venue=')
  assert.equal((await entryStatus(freshGuest)).commentsPaused, true)
  const rejected = await request(comments, freshGuest, { text: '停止中の拒否' }, 409)
  const rejection = await rejected.json() as { data: { code: string } }
  assert.equal(rejection.data.code, 'COMMENTS_PAUSED')
  await request(comments, adminEntry, { text: '管理者の投稿' }, 201)
  await request(comments, adminEntry, { text: '管理者の連投' }, 429)
  await request(comments, hostEntry, { text: '共同ホストの投稿' }, 201)
  const countBeforeClear = (await adminStats()).commentCount
  await request(clear, emergencyHost, { accessVersion })
  assert.equal((await adminStats()).commentCount, countBeforeClear)
  assert.equal((await venueState()).commentsPaused, true)
  await vi.waitFor(() => assert.deepEqual(projected.map(message => message.type), [
    'player.accepted', 'comment.created', 'venue.updated', 'comment.created', 'comment.created', 'comments.cleared',
  ]))
  assert.deepEqual(audienceUpdates.map(message => message.type), ['venue.updated', 'venue.updated'])

  const acceptedBeforeReconnect = projected[0]
  assert.ok(acceptedBeforeReconnect.type === 'player.accepted')
  const projectionClosed = waitFor(projection, 'close')
  projection.close(3001)
  await projectionClosed
  const reconnected = presenter(guest, acceptedBeforeReconnect.token)
  const afterReconnect = collect(reconnected)
  await vi.waitFor(() => {
    const message = afterReconnect[0]
    assert.ok(message?.type === 'player.accepted' && message.commentsPaused)
  })

  const sqlite = new DatabaseSync(join(dir.path, 'test.sqlite'))
  try {
    sqlite.exec(`CREATE TRIGGER reject_comments_resume BEFORE UPDATE OF commentsPaused ON venue
      BEGIN SELECT RAISE(ABORT, 'test update failure'); END`)
    await request(pause, admin, { accessVersion, paused: false }, 500)
    assert.equal((await venueState()).commentsPaused, true)
    assert.equal(afterReconnect.length, 1)
  } finally {
    sqlite.exec('DROP TRIGGER IF EXISTS reject_comments_resume')
    sqlite.close()
  }
  await request(pause, admin, { accessVersion, paused: false })
  await request(comments, freshGuest, { text: '再開後の投稿' }, 201)
  await vi.waitFor(() => assert.deepEqual(afterReconnect.map(message => message.type), [
    'player.accepted', 'venue.updated', 'comment.created',
  ]))

  const changes = await Promise.all([true, false, true].map(async paused =>
    (await request(pause, admin, { accessVersion, paused })).json() as Promise<AdminVenue>))
  const lastChange = changes.reduce((last, change) => change.revision > last.revision ? change : last)
  assert.equal((await venueState()).commentsPaused, lastChange.commentsPaused)
  await request(pause, admin, { accessVersion, paused: true })
  await stop()
  server = start()
  await ready()
  assert.equal((await venueState()).commentsPaused, true)
  assert.equal((await entryStatus(freshGuest)).commentsPaused, true)
  const afterRestart = await venueState()
  const closedVenue = await (await request(venue, admin, { revision: afterRestart.revision, isOpen: false })).json() as AdminVenue
  assert.equal(closedVenue.commentsPaused, false)
  await request(venue, admin, { revision: closedVenue.revision, isOpen: true })
  await request(pause, admin, { accessVersion, paused: true }, 409)
  await request(clear, admin, { accessVersion }, 409)
  assert.equal((await venueState()).commentsPaused, false)
  for (const record of auditRecords()) {
    // auth.login.rejectedはBA由来のみIDなし、CP-LT補完（cohost.login）だけtransport=httpでrequestIdを持つ。
    const httpOrigin = httpEvents.has(String(record.event)) || (String(record.event) === 'auth.login.rejected' && record.transport === 'http')
    if (httpOrigin && record.aggregated !== true) assert.match(String(record.requestId), requestUuid, String(record.event))
    else assert.equal(record.requestId, undefined, String(record.event))
  }
  assert.match(logs, /"event":"comments.cleared"/)
  assert.doesNotMatch(logs, /"role":/)
  // HTTP管理操作の実行者は既存の認証コンテキストから確定した値だけを持つ。
  for (const event of ['venue.updated', 'comments.acceptance_updated', 'comments.cleared', 'player.kicked', 'cohost.changed']) {
    assert.ok(auditRecords().some(record => record.event === event && record.actorRole !== undefined), event)
  }
  // 共同ホストはactorRoleだけを持ち、Better AuthのユーザーIDを付けない。
  assert.ok(auditRecords().some(record => record.event === 'comments.cleared' && record.actorRole === 'cohost' && record.actorId === undefined))
  assert.ok(auditRecords().some(record => record.event === 'comments.acceptance_updated' && record.commentsPaused === true && record.changed === false))
  assert.equal(logs.includes('共同ホストの投稿'), false)
  for (const value of [issued.pin, credentials.pin, host.split('=')[1], encryptionKey, authSecret]) {
    assert.equal(logs.includes(value), false)
  }
})
