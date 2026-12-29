import { mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({
  stdout: [] as string[],
  modules: [] as string[],
  failure: '',
  stdoutFailure: false,
  emit: vi.fn(),
  stop: vi.fn(async () => {}),
  shutdown: vi.fn(async () => {}),
  startBuffer: vi.fn(),
}))

vi.mock('node:module', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:module')>()
  const require = actual.createRequire(import.meta.url)
  const { pino } = require('pino') as typeof import('pino')
  return {
    ...actual,
    createRequire: () => (name: string) => {
      state.modules.push(name)
      if (name === 'pino') {
        return { pino: (options: import('pino').LoggerOptions) => pino(options, { write: line => {
          if (state.stdoutFailure) throw Error('private-output-error')
          state.stdout.push(line)
        } }) }
      }
      if (name === state.failure) throw new Error('private-initialization-error')
      if (name === '@opentelemetry/sdk-logs') {
        return {
          LoggerProvider: class {
            getLogger() {
              if (state.failure === 'getLogger') throw new Error('private-initialization-error')
              return { emit: state.emit }
            }
            shutdown = state.shutdown
          },
        }
      }
      return require(name)
    },
  }
})

vi.mock('../utils/bounded-logs.ts', () => ({
  createBoundedLogs(_report: unknown, headersFromFile?: string) {
    state.startBuffer(headersFromFile)
    if (state.failure === 'worker') throw new Error('private-initialization-error')
    return { canEmit: () => true, processor: {}, stop: state.stop, snapshot: () => ({}) }
  },
}))

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  state.stdout.length = 0
  state.modules.length = 0
  state.failure = ''
  state.stdoutFailure = false
  vi.stubEnv('LOG_LEVEL', 'trace')
  vi.stubEnv('OTEL_LOGS_EXPORTER', 'otlp')
  vi.stubEnv('OTEL_EXPORTER_OTLP_LOGS_ENDPOINT', 'http://localhost:4318/v1/logs')
  vi.stubEnv('OTEL_EXPORTER_OTLP_LOGS_PROTOCOL', 'http/protobuf')
  vi.stubEnv('CPLT_OTLP_HEADERS_FILE', undefined)
  vi.stubEnv('OTEL_EXPORTER_OTLP_LOGS_HEADERS', undefined)
  vi.stubEnv('OTEL_EXPORTER_OTLP_HEADERS', undefined)
})

test.each(['valid', 'missing', 'invalid', 'conflict'])('SecretファイルからOTLP認証を設定する（%s）', async mode => {
  using directory = mkdtempDisposableSync(join(tmpdir(), 'cplt-otlp-'))
  const path = join(directory.path, 'headers')
  const header = 'authorization=Basic%20' + encodeURIComponent(Buffer.from('test:dummy-secret').toString('base64'))
  if (mode !== 'missing') writeFileSync(path, mode === 'invalid' ? 'dummy-secret' : header + '\n')
  if (mode === 'conflict') vi.stubEnv('OTEL_EXPORTER_OTLP_HEADERS', header)
  vi.stubEnv('CPLT_OTLP_HEADERS_FILE', path)
  const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
  const { logger, logProvider, shutdownLogs } = await import('../utils/logger.ts')
  logger.info({ event: 'nitro.start' })
  expect(JSON.parse(state.stdout[0])).toMatchObject({ event: 'nitro.start' })
  if (mode === 'valid') {
    expect(logProvider).toBeDefined()
    expect(state.startBuffer).toHaveBeenCalledWith(header)
    await shutdownLogs()
  } else {
    expect(logProvider).toBeUndefined()
    expect(state.startBuffer).not.toHaveBeenCalled()
    expect(stderr).toHaveBeenCalledWith('{"event":"otlp.initialization.failed","reason":"invalid_settings"}\n')
  }
  expect(JSON.stringify([state.stdout, stderr.mock.calls])).not.toContain('dummy-secret')
  expect(JSON.stringify([state.stdout, stderr.mock.calls])).not.toContain(header)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

test('shutdownとcloseが同じ終了処理を待ち、終了集計を一度だけ出す', async () => {
  const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
  const { shutdownLogs, logger } = await import('../utils/logger.ts')
  const shutdown = shutdownLogs()
  expect(shutdownLogs()).toBe(shutdown)
  logger.info({ event: 'nitro.close' })
  await shutdown
  expect(shutdownLogs()).toBe(shutdown)
  expect(state.shutdown).toHaveBeenCalledTimes(1)
  expect(state.stop).toHaveBeenCalledTimes(1)
  expect(stderr.mock.calls.filter(([line]) => String(line).includes('otlp.buffer.final'))).toHaveLength(1)
  expect(state.stdout.some(line => JSON.parse(line).event === 'nitro.close')).toBe(true)
})

test('OTLPを無効にするとSDKとWorkerを起動せず、標準出力を維持する', async () => {
  vi.stubEnv('OTEL_LOGS_EXPORTER', undefined)
  const { logger, logProvider } = await import('../utils/logger.ts')
  logger.info({ event: 'nitro.start' })
  expect(logProvider).toBeUndefined()
  expect(state.modules).toEqual(['pino'])
  expect(state.startBuffer).not.toHaveBeenCalled()
  expect(JSON.parse(state.stdout[0])).toMatchObject({ event: 'nitro.start', level: 30 })
})

test('投影済み属性と発生時刻を標準出力とSDKで共用する', async () => {
  const { logger } = await import('../utils/logger.ts')
  const projection = vi.spyOn(Object, 'getOwnPropertyDescriptor')
  const secret = 'private-log-input'
  const input = { event: 'ws.accepted', channel: 'presenter', reconnecting: true, err: new Error(secret), password: secret, msg: secret }
  const levels = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const
  for (const [index, levelName] of levels.entries()) {
    logger[levelName](input, secret)
    const { msg, time, level, ...attributes } = JSON.parse(state.stdout[index])
    expect(level).toBe(30)
    expect(attributes).toMatchObject({ event: 'ws.accepted', channel: 'presenter' })
    expect(attributes).not.toHaveProperty('reconnecting')
    expect(state.emit.mock.calls[index][0]).toEqual({
      body: msg, attributes, timestamp: Date.parse(time),
      severityNumber: 9, severityText: 'info',
    })
  }
  expect(projection.mock.calls.filter(([obj, key]) => obj === input && key === 'event')).toHaveLength(levels.length)
  logger.warn({ event: secret }, secret)
  expect(JSON.parse(state.stdout.at(-1)!)).toMatchObject({ event: 'log.unclassified' })
  expect(JSON.stringify([state.stdout, state.emit.mock.calls])).not.toContain(secret)
})

test('拒否の初回と集約をstdout・OTLPへ同じ属性・Severityで投影する', async () => {
  vi.useFakeTimers()
  const { logger, shutdownLogs } = await import('../utils/logger.ts')
  const secret = 'private-output-error\nsecret'
  const input = { event: 'authz.access.denied', actorId: 'admin', actorRole: 'admin', operation: 'venue.update', reason: 'insufficient_permission', transport: 'http', requestId: '11111111-1111-4111-8111-111111111111', password: secret, cookie: secret, token: secret, pin: secret, body: secret, headers: { authorization: secret }, err: new Error(secret), msg: secret }
  logger.warn(input, secret)
  logger.warn({ ...input, requestId: '22222222-2222-4222-8222-222222222222' }, secret)
  expect(state.stdout).toHaveLength(1)
  expect(JSON.parse(state.stdout[0]).requestId).toBe(input.requestId)
  vi.advanceTimersByTime(60_000)
  expect(state.stdout).toHaveLength(2)
  for (const [index, line] of state.stdout.entries()) {
    const { msg, level, time, ...attributes } = JSON.parse(line)
    expect(level).toBe(40)
    expect(state.emit.mock.calls[index][0]).toEqual({ body: msg, attributes, timestamp: Date.parse(time), severityNumber: 13, severityText: 'warn' })
  }
  const summary = JSON.parse(state.stdout[1])
  expect(summary).toMatchObject({ aggregated: true, count: 1, windowSeconds: 60 })
  expect(summary).not.toHaveProperty('requestId')
  expect(summary).not.toHaveProperty('actorId')
  expect(JSON.stringify([state.stdout, state.emit.mock.calls])).not.toContain('private-output-error')
  await shutdownLogs()
})

test('サーバー生成の同一requestIdをHTTP監査のstdout・OTLP双方で共有する', async () => {
  const { H3Event } = await import('h3')
  const { initializeRequestId } = await import('../utils/request-id')
  const { writeOperatorAudit } = await import('../utils/operator-audit')
  const event = new H3Event(new Request('http://localhost/api/admin/operators', {
    headers: { 'x-request-id': '55555555-5555-4555-8555-555555555555' },
  }))
  initializeRequestId(event)
  writeOperatorAudit(event, 'admin.action.completed', 'operator.list')
  writeOperatorAudit(event, 'admin.action.completed', 'invitation.issue')
  expect(state.stdout).toHaveLength(2)
  expect(event.context.requestId).toMatch(/^[0-9a-f-]{36}$/)
  expect(event.context.requestId).not.toBe(event.req.headers.get('x-request-id'))
  for (const [index, line] of state.stdout.entries()) {
    const { msg, time, level, ...attributes } = JSON.parse(line)
    expect(attributes.requestId).toBe(event.context.requestId)
    expect(state.emit.mock.calls[index][0]).toEqual({ body: msg, attributes, timestamp: Date.parse(time), severityNumber: 9, severityText: 'info' })
    expect(level).toBe(30)
  }
})

test('出力障害を隔離し、他方の出力先を継続する', async () => {
  const { logger } = await import('../utils/logger.ts')
  state.emit.mockImplementationOnce(() => { throw Error('private-output-error') })
  expect(() => logger.info({ event: 'nitro.start' })).not.toThrow()
  expect(state.stdout).toHaveLength(1)
  state.stdoutFailure = true
  expect(() => logger.info({ event: 'nitro.close' })).not.toThrow()
  expect(state.emit).toHaveBeenCalledTimes(2)
})

test('未知イベントの固定フォールバックは呼び出しSeverityを維持する', async () => {
  const { logger } = await import('../utils/logger.ts')
  const names = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const
  for (const [index, name] of names.entries()) {
    logger[name]({ event: 'unknown-secret' })
    expect(JSON.parse(state.stdout[index])).toMatchObject({ event: 'log.unclassified', level: (index + 1) * 10 })
    expect(state.emit.mock.calls[index][0]).toMatchObject({ severityNumber: [1, 5, 9, 13, 17, 21][index], severityText: name })
  }
})

test.each([
  ['invalid_settings', ''],
  ['initialization_failed', '@opentelemetry/sdk-logs'],
  ['initialization_failed', 'worker'],
  ['initialization_failed', 'getLogger'],
])('OTLPの%sでも標準出力を維持する（失敗箇所 %s）', async (reason, failure) => {
  state.failure = failure
  if (!failure) vi.stubEnv('OTEL_EXPORTER_OTLP_LOGS_ENDPOINT', 'http://user:private-initialization-error@localhost/v1/logs')
  const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
  const { logger, logProvider, shutdownLogs } = await import('../utils/logger.ts')
  logger.info({ event: 'nitro.start' })
  await shutdownLogs()
  expect(logProvider).toBeUndefined()
  expect(stderr).toHaveBeenCalledWith(JSON.stringify({ event: 'otlp.initialization.failed', reason }) + '\n')
  expect(JSON.stringify(stderr.mock.calls)).not.toContain('private-initialization-error')
  expect(JSON.parse(state.stdout[0])).toMatchObject({ event: 'nitro.start', level: 30 })
  expect(state.startBuffer).toHaveBeenCalledTimes(failure === 'worker' || failure === 'getLogger' ? 1 : 0)
  expect(state.stop).toHaveBeenCalledTimes(failure === 'getLogger' ? 1 : 0)
  expect(state.shutdown).toHaveBeenCalledTimes(failure === 'getLogger' ? 1 : 0)
})
