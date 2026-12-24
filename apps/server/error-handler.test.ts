import { H3Event, HTTPError } from 'h3'
import { expect, it, vi } from 'vitest'
import handleError from './error-handler'

vi.mock('nitro/app', () => ({
  serverFetch: () => new Response('<div id="app"></div>'),
}))

it.each([403, 418, 429, 500, 503, 599])('画面にHTTP %iを渡し、内部情報を表示しない', async status => {
  const event = new H3Event(new Request('https://example.test/page', { headers: { accept: 'text/html' } }))
  const error = new HTTPError({ status, message: 'internal detail' })
  const response = await handleError(error, event, {
    defaultHandler: () => ({ status, body: error.message }),
  })
  expect(response?.status).toBe(status)
  expect(await response?.text()).toBe(`<div id="app" data-error-status="${status}"></div>`)
})
