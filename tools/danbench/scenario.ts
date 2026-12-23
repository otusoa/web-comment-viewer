import http from 'k6/http'
import { Counter, Trend } from 'k6/metrics'
import { WebSocket } from 'k6/websockets'
import type { Options } from 'k6/options'

const { ORIGIN: origin, CASE: scenario } = __ENV
const users = Number(__ENV.USERS)
const ms = Number(__ENV.MS)
const presenterOnly = __ENV.DELIVERY === 'presenter'
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw Error('pnpm danbench から実行してください')
export const options: Options = {
  scenarios: { venue: { executor: 'per-vu-iterations', vus: 1, iterations: 1, maxDuration: Math.ceil(ms / 1000 + 90) + 's' } },
  thresholds: {
    dan_completed: ['count==1'], dan_posted: ['count>0'], http_req_failed: ['rate==0'],
    ...Object.fromEntries(['missing','invalid','disconnected','errors','duplicates','rejected','transportErrors','badResponses','unexpectedParticipants','historyErrors']
      .map(key => ['dan_' + key, ['count==0']])),
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max', 'count'],
}

const totals = { connected: 0, reconnects: 0, posted: 0, expected: 0, received: 0, missing: 0,
  attempts: 0, transportErrors: 0, badResponses: 0, unconfirmed: 0, unexpectedParticipants: 0, historyErrors: 0,
  duplicates: 0, invalid: 0, disconnected: 0, errors: 0, limited: 0, serverErrors: 0, rejected: 0, completed: 0 }
const counters = Object.entries(totals).map(([name]) => [name as keyof typeof totals, new Counter('dan_' + name)] as const)
const delivery = new Trend('dan_delivery', true)
const posting = new Trend('dan_post', true)
const presenter = new Trend('dan_presenter', true)
const connection = new Trend('dan_connection', true)
const entry = new Trend('dan_entry', true)
const active = new Trend('dan_active', true)
const now = () => Date.now()
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

// 一つのイベントループで全セッションの投稿IDと受信先を突き合わせる。
export default async function venue() {
  const jars: http.CookieJar[] = []
  const cookies = new Set<string>()
  const sockets: WebSocket[] = []
  const planned = new Set<WebSocket>()
  function api(path: string, index: number, body?: object, status = 200) {
    return http.asyncRequest(body ? 'POST' : 'GET', origin + '/api/' + path, JSON.stringify(body) ?? null, {
      headers: { Origin: origin, 'Content-Type': 'application/json' }, jar: jars[index],
      timeout: '15s', redirects: 0, responseCallback: http.expectedStatuses(status),
    })
  }
  type Receipt = { start: number, seen: Uint8Array, count: number, id?: string, accepted?: boolean }
  const pending = new Map<string, Receipt>()
  async function connect(index: number) {
    const start = now()
    if (!jars[index]) {
      jars[index] = new http.CookieJar()
      const response = await api('venue/enter', index, {})
      const token = jars[index].cookiesForURL(origin + '/api/comments').cp_lt_venue?.[0]
      if (response.status !== 200 || !token) throw Error('入場失敗 HTTP ' + response.status)
      cookies.add(token)
    }
    const role = index === 0 ? 'presenter' : 'participant'
    const socket = new WebSocket(origin.replace('http:', 'ws:') + '/ws/' + role, null,
      { headers: { Origin: origin }, jar: jars[index] })
    sockets[index] = socket
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('接続タイムアウト')), 15000)
      const ready = () => { clearTimeout(timer); resolve() }
      socket.onopen = () => index ? ready() : socket.send(JSON.stringify({ type: 'player.join' }))
      socket.onclose = () => {
        if (!planned.delete(socket)) {
          totals.disconnected++
          clearTimeout(timer)
          reject(Error('予期しない切断'))
        }
      }
      socket.onerror = event => {
        if (totals.errors < 3) console.error('WebSocket', index, planned.has(socket) ? '切断中' : '接続中', event?.error)
        totals.errors++
        clearTimeout(timer)
        reject(Error('WebSocket接続失敗'))
      }
      socket.onmessage = event => {
        const msg = JSON.parse(String(event?.data))
        if (!index && msg.type === 'player.accepted') return ready()
        if (msg.type !== 'comment.created') return
        if (presenterOnly && index !== 0) { totals.unexpectedParticipants++; return }
        const { text, id } = msg.comment
        const item = pending.get(text)
        if (!item || !id || (item.id && item.id !== id) || index >= item.seen.length) {
          totals.invalid++
          return
        }
        item.id = id
        if (item.seen[index]) { totals.duplicates++; return }
        item.seen[index] = 1
        item.count++
        const elapsed = now() - item.start
        delivery.add(elapsed)
        if (!index) presenter.add(elapsed)
      }
    })
    connection.add(now() - start)
    totals.connected++
  }

  let sequence = 0
  async function post(index: number, expectLimit = false) {
    const text = '拍手' + (++sequence)
    const item: Receipt = { start: now(), seen: new Uint8Array(presenterOnly ? 1 : sockets.length), count: 0 }
    pending.set(text, item)
    totals.attempts++
    const r = await api('comments', index, { text }, expectLimit ? 429 : 201).catch(() => null)
    // 接続拒否時は本文がない。ほかの投稿を中断せず、応答なしとして集計する。
    if (!r || !r.status) { totals.transportErrors++; return }
    posting.add(now() - item.start)
    if (r.status === 429) totals.limited++
    if (r.status >= 500) totals.serverErrors++
    if (r.status !== (expectLimit ? 429 : 201)) totals.rejected++
    item.accepted = r.status === 201
    if (!item.accepted) return
    totals.posted++
    totals.expected += item.seen.length
    try {
      const response = r.json() as { id?: string, text?: string }
      if (typeof response?.id !== 'string' || !response.id || response.text !== text) {
        totals.badResponses++
        return
      }
      if (item.id && item.id !== response.id) totals.invalid++
      item.id = response.id
    } catch {
      totals.badResponses++
    }
  }
  // 長時間試験でも全コメントの受信表を保持し続けない。
  function collect(final = false) {
    for (const [key, item] of pending) {
      if (!final && now() - item.start < 15000) continue
      if (item.accepted) {
        totals.received += item.count
        totals.missing += item.seen.length - item.count
      } else if (item.accepted === false) totals.invalid += item.count
      else totals.unconfirmed += item.count
      pending.delete(key)
    }
  }
  async function drain() {
    const deadline = now() + 10000
    while ([...pending.values()].some(i => i.accepted && i.count < i.seen.length) && now() < deadline) await wait(20)
  }

  const started = now()
  console.log('danbench', scenario, users, '人 + 登壇者1人', ms, 'ms')
  try {
    const initial = scenario === 'stress' ? Math.min(users, 100) : users
    // 一斉入場の試験以外では、準備時にOSの接続待ちキューを埋めない。
    const batch = scenario === 'entry' ? initial + 1 : 100
    for (let start = 0; start <= initial; start += batch) {
      await Promise.all(Array.from({ length: Math.min(batch, initial + 1 - start) }, (_, i) => connect(start + i)))
    }
    entry.add(now() - started)
    const begin = now()
    let cursor = 0, round = 0
    do {
      const tick = now()
      if (scenario === 'stress') {
        const target = Math.min(users, 100 * (1 + Math.floor((tick - begin) / ms * Math.ceil(users / 100))))
        const next = sockets.length
        await Promise.all(Array.from({ length: target + 1 - next }, (_, i) => connect(next + i)))
      }
      if (scenario === 'reconnect') {
        await drain()
        await Promise.all(sockets.slice(1).map(async socket => {
          planned.add(socket)
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => reject(Error('切断タイムアウト')), 5000)
            socket.addEventListener('close', () => { clearTimeout(timer); resolve() })
            socket.close()
          })
        }))
        // 実際の参加者画面と同じ再接続待ち時間を設ける。
        await wait(3000)
        const width = Number(__ENV.RECONNECT_BATCH)
        for (let start = 1; start <= users; start += width) {
          const size = Math.min(width, users + 1 - start)
          await Promise.all(Array.from({ length: size }, async (_, i) => {
            await connect(start + i)
            totals.reconnects++
          }))
        }
      }
      const count = sockets.length - 1
      if (scenario === 'rate-limit') {
        await post(1)
        await post(1, true)
        break
      }
      const all = scenario === 'burst'
      const size = all ? count : Math.min(10, count)
      await Promise.all(Array.from({ length: size }, () => post(1 + cursor++ % count)))
      collect()
      if (scenario === 'entry') break
      round++
      if (round % 10 === 0) console.log(count, '人', totals.posted, '件投稿')
      const delay = all || count < 20 ? 1200 : Math.max(0, 1000 - (now() - tick))
      await wait(Math.min(delay, Math.max(0, begin + ms - now())))
    } while (now() - begin < ms)
    active.add(now() - begin)
    await drain()
    await wait(600)
    if (cookies.size !== users + 1 || sockets.some(s => s.readyState !== 1)) totals.errors++
    try {
      const history = await api('comments', 1)
      const list = history.status === 200 ? history.json() as {id: string}[] : null
      if (!Array.isArray(list) || list.length !== Math.min(100, totals.posted) ||
          new Set(list.map(c => c.id)).size !== list.length) totals.historyErrors++
    } catch {
      totals.historyErrors++
    }
    totals.completed++
  } finally {
    collect(true)
    for (const socket of sockets) {
      if (socket) { planned.add(socket); socket.close() }
    }
    for (const [key, counter] of counters) counter.add(totals[key])
  }
}
