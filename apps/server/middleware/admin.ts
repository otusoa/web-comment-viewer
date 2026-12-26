import { defineMiddleware } from 'h3'
import { requireAccount, requireAdmin, requireOperator } from '../utils/require-admin'

const shared = new Set([
  'GET /api/admin/stats',
  'GET /api/admin/venue',
  'PATCH /api/admin/venue',
  'GET /api/admin/pin',
  'POST /api/admin/presenter/kick',
  'PATCH /api/admin/comments',
  'POST /api/admin/comments/clear',
])

export default defineMiddleware(async (event) => {
  const path = event.url.pathname
  if (path === '/api/admin' || path.startsWith('/api/admin/')) {
    if (shared.has(`${event.req.method} ${path}`)) await requireOperator(event)
    else if (['/api/admin/cohost', '/api/admin/account', '/api/admin/pin/regenerate', '/api/admin/sessions'].includes(path)) await requireAccount(event)
    else await requireAdmin(event)
  }
})
