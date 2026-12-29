// 合成ログを OTLP/HTTP (JSON mapping) で送信するテスト用生成器。アプリのロガーは使わない。
// 例: node tools/otel/validation/grafana-logs-gen.mjs http://127.0.0.1:4318 poc-run-1 30
const endpoint = process.argv[2] ?? 'http://127.0.0.1:4318'
const runId = process.argv[3] ?? `poc-${Date.now()}`
const count = Number(process.argv[4] ?? 12)
const severities = [
  { severityText: 'INFO', severityNumber: 9, level: 'info' },
  { severityText: 'WARN', severityNumber: 13, level: 'warn' },
  { severityText: 'ERROR', severityNumber: 17, level: 'error' },
]

const stringValue = value => ({ stringValue: String(value) })
const now = BigInt(Date.now()) * 1000000n
const logRecords = []
for (let i = 0; i < count; i++) {
  const sev = severities[i % severities.length]
  logRecords.push({
    timeUnixNano: String(now + BigInt(i) * 1000000n),
    observedTimeUnixNano: String(now + BigInt(i) * 1000000n),
    severityText: sev.severityText,
    severityNumber: sev.severityNumber,
    eventName: `poc.grafana.${sev.level}`,
    body: stringValue(`poc.grafana ${sev.level} run=${runId} seq=${i}`),
    attributes: [
      { key: 'event', value: stringValue(`poc.grafana.${sev.level}`) },
      { key: 'poc.run_id', value: stringValue(runId) },
      { key: 'poc.seq', value: { intValue: String(i) } },
    ],
  })
}

const payload = {
  resourceLogs: [{
    resource: {
      attributes: [
        { key: 'service.name', value: stringValue('cp-lt-grafana-poc') },
        { key: 'service.version', value: stringValue('0.0.0-poc') },
        { key: 'deployment.environment.name', value: stringValue('mac-stage-poc') },
      ],
    },
    scopeLogs: [{
      scope: { name: 'grafana-logs-poc' },
      logRecords,
    }],
  }],
}

const url = new URL('/v1/logs', endpoint)
const response = await fetch(url, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(payload),
  signal: AbortSignal.timeout(10000),
})
const text = await response.text()
console.log(JSON.stringify({ url: url.toString(), runId, count, status: response.status, reply: text.slice(0, 200) }))
if (!response.ok) process.exit(1)
