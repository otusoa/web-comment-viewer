import { defineErrorHandler } from 'nitro'
import { serverFetch } from 'nitro/app'

export default defineErrorHandler(async (error, event, { defaultHandler }) => {
  // API・配信・静的ファイルはNitroの標準応答に任せる。
  if (!event.req.headers.get('accept')?.includes('text/html')) return
  const { pathname } = new URL(event.req.url)
  if (/^\/(api|ws|assets)(\/|$)/.test(pathname) || pathname === '/index.html') return

  const result = await defaultHandler(error, event, { json: true })
  const status = result.status ?? 500
  if (!Number.isInteger(status) || status < 400 || status > 599) return

  const entry = await serverFetch('/index.html')
  if (!entry.ok) return
  // 例外の内容は公開せず、ステータスだけをVueに渡す。
  const html = (await entry.text()).replace('id="app"', `id="app" data-error-status="${status}"`)
  const headers = new Headers(result.headers)
  headers.set('Content-Type', 'text/html; charset=utf-8')
  headers.set('Cache-Control', 'no-store')
  headers.delete('Content-Length')
  return new Response(html, { status, headers })
})
