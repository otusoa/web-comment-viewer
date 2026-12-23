import { existsSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { cpus } from 'node:os'
import type { Sample } from './server.mts'

type Result = {
  scenario: string, users: number, duration: string, delivery: string, reconnectBatch?: number, entryMs: number, activeMs: number,
  ok: boolean, failure: string, totals: Record<string, number>, samples: Sample[],
  latency: Record<string, Record<string, number> | null>,
}
const fmt = (n: number) => Number(n.toFixed(2))
const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

export function report(result: Result, time: string, path: string) {
  const { samples, totals, latency, scenario, users, ok, failure } = result
  const status = ok ? 'PASS' : 'FAIL'
  const machine = cpus()[0]?.model + ' / ' + process.platform + ' / Node ' + process.version
  const resources = Object.fromEntries((['cpu', 'rss'] as const).map(key => {
    const data = samples.map(s => s[key]).sort((a,b) => a-b)
    return [key, data.length ? {
      mean: fmt(data.reduce((a,b) => a+b, 0) / data.length),
      p95: fmt(data[Math.ceil(data.length * .95)-1]), peak: fmt(data.at(-1)!),
      last: fmt(samples.at(-1)![key]),
    } : null]
  }))
  function table(rows: Result['latency']) {
    const keys = Object.keys(Object.values(rows).find(Boolean) ?? {})
    return '<table><tr><th></th>' + keys.map(k => '<th>' + k + '</th>').join('') + '</tr>' +
      Object.entries(rows).map(([name,row]) => '<tr><th>' + name + '</th>' +
        keys.map(k => '<td>' + (row ? fmt(row[k]) : '—') + '</td>').join('') + '</tr>').join('') + '</table>'
  }
  function chart(key: 'cpu' | 'rss', label: string) {
    if (!samples.length) return ''
    const max = resources[key]!.peak
    const start = samples[0].seconds
    const span = samples.at(-1)!.seconds - start
    const points = samples.map(s => fmt(800*(s.seconds-start)/(span || 1)) + ',' + fmt(120-115*s[key]/(max || 1)))
    return `<h3>${label}　最大 ${max}</h3><svg viewBox="0 0 800 122">
      <polyline points="${points.join(' ')}" fill="none" stroke="#087f73" stroke-width="2"/></svg>
      <footer>0 秒<span>${fmt(span)} 秒</span></footer>`
  }
  writeFileSync(path + '.json', JSON.stringify({ time, machine, resources, ...result }, null, 2))
  writeFileSync(path + '.html', `<!doctype html><html lang="ja"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1"><title>danbench / ${scenario}</title>
  <style>body{max-width:860px;margin:4% auto;padding:0 16px;color:#18324a;font:16px system-ui}
  h1{color:${ok ? '#087f73' : '#b32a26'}}section{overflow:auto}table{width:100%;text-align:right;border-collapse:collapse}
  th,td{padding:8px;border-bottom:1px solid #dae5e9}th:first-child{text-align:left}
  svg{background:#eff7f7;width:100%}footer{display:flex;justify-content:space-between}</style>
  <h1>danbench / ${scenario} · ${status}</h1>${escape(failure)}
  ${result.reconnectBatch ? '<p>全参加者を切断後、最大 ' + result.reconnectBatch + ' 人ずつ再接続</p>' : ''}
  <p>k6 の1 VUで個別の入場セッションを操作しています。
  ${existsSync(path + '.k6.html') ? `<a href="${basename(path)}.k6.html">k6 ダッシュボード</a>` : ''}
  <a href="${basename(path)}.k6.json">k6 集計データ</a></p>
  <p>${time} · ${escape(machine)}</p><p>参加者 ${users} 人 ＋ 登壇者1人　入場 ${fmt(result.entryMs)} ms　負荷時間 ${fmt(result.activeMs/1000)} 秒</p>
  <h2>投稿成功 ${totals.posted} / ${totals.attempts} 件</h2>
  <p>応答なし ${totals.transportErrors} 件　201応答の形式不正 ${totals.badResponses} 件　投稿結果不明の受信 ${totals.unconfirmed} 件</p>
  <h2>配信（${result.delivery === 'presenter' ? '登壇者のみ' : '全員'}） ${totals.received} / ${totals.expected} 件</h2>
  <section><h2>遅延（ms）</h2>${table(latency)}<h2>サーバー負荷</h2>
  <p>CPU は1コアを100%、RSS は MiB。入場から終了まで約500msごとに計測。</p>
  ${table(resources)}</section>${chart('cpu','CPU (%)')}${chart('rss','RSS (MiB)')}
  <h2>集計</h2>${table(Object.fromEntries(Object.entries(totals).map(([k,count])=>[k,{count}])))}</html>`)
  console.table(totals)
  console.table(latency)
  console.table(resources)
  console.log(status, failure, path + '.html')
}
