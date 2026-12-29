import { createRequire } from 'node:module'
import { Worker } from 'node:worker_threads'
import type { LogRecordExporter, ReadableLogRecord } from '@opentelemetry/sdk-logs'

type WorkerRecord = Omit<ReadableLogRecord, 'resource'> & {
  resource: Pick<ReadableLogRecord['resource'], 'attributes' | 'schemaUrl'>
}
type Batch = { id: number; records: WorkerRecord[] }

// Nitro のバンドルからも起動できるよう、Worker の処理は外側の変数を参照しない。
function runExporter() {
  const { parentPort, workerData } = process.getBuiltinModule('node:worker_threads')!
  const load = process.getBuiltinModule('node:module')!.createRequire(workerData.exporter)
  const { OTLPLogExporter }: typeof import('@opentelemetry/exporter-logs-otlp-proto') = load(workerData.exporter)
  const { resourceFromAttributes }: typeof import('@opentelemetry/resources') = load(workerData.resources)
  const exporter = new OTLPLogExporter({ timeoutMillis: workerData.timeoutMillis })

  parentPort!.on('message', ({ id, records }: Batch) => {
    const resources = new Map<WorkerRecord['resource'], ReadableLogRecord['resource']>()
    exporter.export(records.map(record => {
      let resource = resources.get(record.resource)
      if (!resource) {
        resource = resourceFromAttributes(record.resource.attributes, { schemaUrl: record.resource.schemaUrl })
        resources.set(record.resource, resource)
      }
      return { ...record, resource }
    }), result => parentPort!.postMessage({ id, code: result.code }))
  })
}

export function createOtlpWorker(options: {
  timeoutMillis?: number
  headersFromFile?: string
  onUnexpectedExit?: () => void
} = {}) {
  const load = createRequire(import.meta.url)
  const worker = new Worker(`(${runExporter.toString()})()`, {
    eval: true,
    env: options.headersFromFile === undefined ? undefined : {
      ...process.env,
      OTEL_EXPORTER_OTLP_LOGS_HEADERS: options.headersFromFile,
    },
    workerData: {
      exporter: load.resolve('@opentelemetry/exporter-logs-otlp-proto'),
      resources: load.resolve('@opentelemetry/resources'),
      timeoutMillis: options.timeoutMillis,
    },
  })
  const pending = new Map<number, { done: (code: 0 | 1) => void; completion: Promise<void> }>()
  let nextId = 0
  let stopped = false
  let exited = false
  let stopping: Promise<void> | undefined

  worker.on('message', ({ id, code }: { id: number; code: 0 | 1 }) => pending.get(id)?.done(code))
  worker.on('error', () => { stopped = true })
  worker.on('exit', () => {
    stopped = true
    exited = true
    if (!stopping) options.onUnexpectedExit?.()
    for (const batch of pending.values()) batch.done(1)
  })
  worker.unref()

  function stop() {
    stopped = true
    return stopping ??= exited ? Promise.resolve() : worker.terminate().then(() => {})
  }

  const exporter: LogRecordExporter = {
    export(records, callback) {
      if (stopped) {
        callback({ code: 1 })
        return
      }
      const id = nextId++
      let resolve!: () => void
      const completion = new Promise<void>(finish => { resolve = finish })
      const done = (code: 0 | 1) => {
        if (!pending.delete(id)) return
        resolve()
        callback({ code })
      }
      pending.set(id, { completion, done })
      try {
        const resources = new Map<ReadableLogRecord['resource'], WorkerRecord['resource']>()
        worker.postMessage({
          id,
          records: records.map(record => {
            let resource = resources.get(record.resource)
            if (!resource) {
              resource = { attributes: record.resource.attributes, schemaUrl: record.resource.schemaUrl }
              resources.set(record.resource, resource)
            }
            return {
              hrTime: record.hrTime,
              hrTimeObserved: record.hrTimeObserved,
              spanContext: record.spanContext && {
                traceId: record.spanContext.traceId,
                spanId: record.spanContext.spanId,
                traceFlags: record.spanContext.traceFlags,
              },
              severityText: record.severityText,
              severityNumber: record.severityNumber,
              body: record.body,
              eventName: record.eventName,
              resource,
              instrumentationScope: record.instrumentationScope,
              attributes: record.attributes,
              droppedAttributesCount: record.droppedAttributesCount,
            }
          }),
        } satisfies Batch)
      } catch {
        done(1)
      }
    },
    async forceFlush() {
      await Promise.all([...pending.values()].map(batch => batch.completion))
    },
    shutdown: stop,
  }
  return { exporter, stop }
}
