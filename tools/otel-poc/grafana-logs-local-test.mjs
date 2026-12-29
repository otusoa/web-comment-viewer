// Grafana Cloud Logs 先行接続 PoC のローカルDocker検証（実際のAPIキーは使用しない）。
// 実行: node tools/otel-poc/grafana-logs-local-test.mjs
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const image = 'otel/opentelemetry-collector-contrib:0.167.0'
const nodeImage = 'node:24-bookworm-slim'
const pocDir = import.meta.dirname
const configText = readFileSync(path.join(pocDir, 'grafana-logs-poc.yaml'), 'utf8')
const genScript = path.join(pocDir, 'grafana-logs-gen.mjs')
const runSuffix = randomBytes(4).toString('hex')
const net = `grafana-poc-${runSuffix}`
const vol = `grafana-poc-wal-${runSuffix}`
const sinkVol = `grafana-poc-sink-${runSuffix}`
const collector = `grafana-poc-collector-${runSuffix}`
const sink = `grafana-poc-sink-${runSuffix}`
const results = []

function docker(...args) {
  const r = spawnSync('docker', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`docker ${args.slice(0, 2).join(' ')} failed (${r.status}): ${(r.stderr || r.stdout).slice(-800)}`)
  return r.stdout
}
function tryDocker(...args) {
  return spawnSync('docker', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
}
const sleep = ms => new Promise(r => setTimeout(r, ms))

// 下流モック: /__block?on=1|0 で503/200を切り替え、受信したOTLPバイト列を /data に保存する。
const sinkSource = `
const http = require('node:http');
const fs = require('node:fs');
let block = false;
let seq = 0;
http.createServer((req, res) => {
  if (req.url.startsWith('/__block')) {
    block = new URL(req.url, 'http://x').searchParams.get('on') === '1';
    res.end('ok'); return;
  }
  const chunks = [];
  req.on('data', c => chunks.push(c));
  req.on('end', () => {
    seq++;
    fs.writeFileSync('/data/req-' + seq + '-' + (block ? 'blocked' : 'ok') + '.bin', Buffer.concat(chunks));
    console.log(JSON.stringify({ seq, blocked: block }));
    res.writeHead(block ? 503 : 200, { 'content-type': 'application/x-protobuf' }).end();
  });
}).listen(4319, '0.0.0.0');
`

function startSink() {
  docker('run', '-d', '--name', sink, '--network', net, '-v', `${sinkVol}:/data`, nodeImage, 'node', '-e', sinkSource)
}
async function sinkBlock(block) {
  docker('exec', sink, 'node', '-e', `fetch('http://127.0.0.1:4319/__block?on=${block ? 1 : 0}').then(r=>{if(!r.ok)process.exit(1)})`)
}
function sinkFiles(kind) {
  const out = docker('exec', sink, 'node', '-e',
    `const fs=require("fs");console.log(fs.readdirSync("/data").filter(f=>f.endsWith("-${kind}.bin")).length)`).trim()
  return Number(out)
}
function sinkClearFiles() {
  docker('exec', sink, 'node', '-e', 'const fs=require("fs");for(const f of fs.readdirSync("/data"))fs.unlinkSync("/data/"+f)')
}
// exporterの既定はgzip圧縮のため、展開してから文字列の到達を確認する
const gunzipHelper = 'const z=require("zlib");const readAll=()=>fs.readdirSync("/data").map(f=>{const b=fs.readFileSync("/data/"+f);return b[0]===0x1f&&b[1]===0x8b?z.gunzipSync(b):b});'
function sinkHasMarkerInOk(marker) {
  const out = docker('exec', sink, 'node', '-e',
    `const fs=require("fs");${gunzipHelper}let n=0;for(const f of fs.readdirSync("/data")){if(!f.endsWith("-ok.bin"))continue;const b=fs.readFileSync("/data/"+f);const raw=(b[0]===0x1f&&b[1]===0x8b)?require("zlib").gunzipSync(b):b;if(raw.includes(Buffer.from(${JSON.stringify(marker)})))n++}console.log(n)`).trim()
  return Number(out)
}
function sinkCombinedStringsContain(strings) {
  const expr = JSON.stringify(strings)
  const out = docker('exec', sink, 'node', '-e',
    `const fs=require("fs");${gunzipHelper}const all=Buffer.concat(readAll());console.log(JSON.stringify(${expr}.map(s=>all.includes(Buffer.from(s)))))`).trim()
  return JSON.parse(out)
}
function resetCollectorVolume() {
  tryDocker('rm', '-f', collector)
  tryDocker('volume', 'rm', '-f', vol)
  docker('volume', 'create', vol)
  sinkClearFiles()
}
function startCollector({ endpoint, extraEnv = [] }) {
  docker('run', '-d', '--name', collector, '--network', net, '--user', '0:0',
    '-v', `${vol}:/var/lib/otelcol`, '-p', '127.0.0.1::4318', '-p', '127.0.0.1::13133',
    '-e', `POC_COLLECTOR_CONFIG=${configText}`, '-e', 'PORT=13133', '-e', 'GOMEMLIMIT=192MiB',
    '-e', `GRAFANA_CLOUD_OTLP_ENDPOINT=${endpoint}`,
    '-e', 'GRAFANA_CLOUD_INSTANCE_ID=dummy-instance', '-e', 'GRAFANA_CLOUD_API_KEY=dummy-api-key-not-real',
    ...extraEnv, image, '--config=env:POC_COLLECTOR_CONFIG')
  const receiverPort = Number(docker('port', collector, '4318/tcp').trim().split(':').pop())
  const healthPort = Number(docker('port', collector, '13133/tcp').trim().split(':').pop())
  return { receiverPort, healthPort }
}
async function waitHealth(port, timeoutMs = 30000) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1500) })).ok) return true
    } catch {}
    await sleep(500)
  }
  return false
}
function runGen(port, runId, count = 12) {
  const r = spawnSync(process.execPath, [genScript, `http://127.0.0.1:${port}`, runId, String(count)], { encoding: 'utf8' })
  return JSON.parse(r.stdout.trim())
}
function collectorLogs() {
  const r = tryDocker('logs', collector)
  return (r.stdout || '') + (r.stderr || '')
}
function walFilesSummary() {
  const out = docker('run', '--rm', '-v', `${vol}:/v:ro`, nodeImage, 'node', '-e',
    `const fs=require("fs");const walk=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(d+"/"+e.name):[[d+"/"+e.name,fs.statSync(d+"/"+e.name).size]]);const f=walk("/v");console.log(JSON.stringify({count:f.length,bytes:f.reduce((s,x)=>s+x[1],0),files:f.map(x=>x[0]).slice(0,6)}))`).trim()
  return JSON.parse(out)
}

try {
  docker('network', 'create', net)
  startSink()
  await sleep(800)

  // A. 模擬受信器への基本疎通と合成ログの内容・終了処理
  let ep = startCollector({ endpoint: `http://${sink}:4319` })
  const healthyA = await waitHealth(ep.healthPort)
  const genA = runGen(ep.receiverPort, `pocA-${runSuffix}`, 12)
  await sleep(2500)
  const logsA = collectorLogs()
  results.push({
    case: 'A-basic',
    healthy: healthyA,
    genStatus: genA.status,
    okBatches: sinkFiles('ok'),
    blockedBatches: sinkFiles('blocked'),
    payloadFieldsFound: sinkCombinedStringsContain(['cp-lt-grafana-poc', 'deployment.environment.name', 'poc.grafana.info', 'poc.grafana.warn', 'poc.grafana.error', `pocA-${runSuffix}`]),
    apiKeyLeakedInLogs: logsA.includes('dummy-api-key-not-real'),
  })
  const tStop = Date.now()
  docker('stop', '-t', 20, collector)
  results.push({ case: 'graceful-shutdown', stopMs: Date.now() - tStop })

  // B-不正認証: 実際のGrafana Cloudエンドポイントへ意図的に誤ったキーで送り、拒否と秘匿を確認（外部ネットワーク利用）
  resetCollectorVolume()
  const dummyWrongKey = `poc-wrong-key-${runSuffix}-not-a-secret`
  ep = startCollector({
    endpoint: 'https://otlp-gateway-prod-ap-northeast-0.grafana.net/otlp',
    extraEnv: ['-e', 'GRAFANA_CLOUD_INSTANCE_ID=1979189', '-e', `GRAFANA_CLOUD_API_KEY=${dummyWrongKey}`],
  })
  const healthyB = await waitHealth(ep.healthPort)
  const genB = runGen(ep.receiverPort, `pocB-badauth-${runSuffix}`, 3)
  await sleep(8000)
  const logsB = collectorLogs()
  const errLines = logsB.split('\n').filter(l => /error|failed|401|403|unauthorized/i.test(l)).slice(-5).map(l => l.slice(0, 600))
  results.push({
    case: 'B-invalid-auth-real-endpoint',
    healthy: healthyB,
    genStatus: genB.status,
    wrongKeyLeaked: logsB.includes(dummyWrongKey) || logsB.includes('Basic '),
    sampleErrors: errLines,
  })

  // C. 下流503でWAL蓄積 → 再起動 → 下流復旧で新規送信なしに到達
  resetCollectorVolume()
  await sinkBlock(true)
  ep = startCollector({ endpoint: `http://${sink}:4319` })
  await waitHealth(ep.healthPort)
  const walMarker = `pocC-wal-${runSuffix}`
  const genC = runGen(ep.receiverPort, walMarker, 9)
  await sleep(4000)
  const walBefore = walFilesSummary()
  // Railwayの再デプロイと同様に、同じVolumeを使ってコンテナを作り直してWALを復旧させる
  docker('rm', '-f', collector)
  ep = startCollector({ endpoint: `http://${sink}:4319` })
  const healthyAfterRestart = await waitHealth(ep.healthPort)
  await sleep(2000)
  const okBeforeUnblock = sinkFiles('ok')
  await sinkBlock(false)
  await sleep(6000)
  results.push({
    case: 'C-wal-recovery',
    genStatus: genC.status,
    okBatchesWhileBlocked: okBeforeUnblock,
    walFilesBeforeRestart: walBefore,
    healthyAfterRestart,
    okBatchesAfterUnblock: sinkFiles('ok'),
    markerBatchesReceivedAfterUnblock: sinkHasMarkerInOk(walMarker),
  })

  // D. 小さなキュー上限での溢れ試験（下流503のまま継続投入し、ディスク使用量が上限付近で頭打ちになるか）
  resetCollectorVolume()
  await sinkBlock(true)
  ep = startCollector({ endpoint: `http://${sink}:4319`, extraEnv: ['-e', 'POC_QUEUE_BYTES=65536'] })
  const healthyD = await waitHealth(ep.healthPort)
  const dStatuses = []
  for (let i = 0; i < 6; i++) dStatuses.push(runGen(ep.receiverPort, `pocD-${i}`, 500).status)
  await sleep(5000)
  const walAfterOverflow = walFilesSummary()
  const metricOut = tryDocker('run', '--rm', '--network', `container:${collector}`, nodeImage, 'node', '-e',
    'fetch("http://127.0.0.1:8888/metrics").then(r=>r.text()).then(t=>console.log(t.split("\\n").filter(l=>l.includes("enqueue_failed")&&!l.startsWith("#")).join("\\n"))).catch(e=>console.log("metric-err:"+e.message))').stdout.trim()
  results.push({
    case: 'D-queue-overflow-cap',
    healthy: healthyD && (await waitHealth(ep.healthPort, 2000)),
    queueCapBytes: 65536,
    walStorage: walAfterOverflow,
    deliveredOkBatches: sinkFiles('ok'),
    senderHttpStatuses: dStatuses,
    enqueueFailedMetrics: metricOut,
  })
  docker('stop', '-t', 20, collector)
} finally {
  console.log(JSON.stringify(results, null, 2))
  tryDocker('rm', '-f', collector, sink)
  tryDocker('volume', 'rm', '-f', vol, sinkVol)
  tryDocker('network', 'rm', net)
}
