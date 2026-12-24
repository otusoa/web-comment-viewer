import { defineMiddleware } from 'h3'
import { requireAdmin, requireOperator } from '../utils/require-admin'

const shared = new Set([
  'GET /api/admin/stats',
  'GET /api/admin/venue',
  'PATCH /api/admin/venue',
  'GET /api/admin/pin',
  'POST /api/admin/presenter/kick',
])

export default defineMiddleware(async (event) => {
  const path = event.url.pathname
  if (path === '/api/admin' || path.startsWith('/api/admin/')) {
    if (shared.has(`${event.req.method} ${path}`)) await requireOperator(event)
    else await requireAdmin(event)
  }
})
