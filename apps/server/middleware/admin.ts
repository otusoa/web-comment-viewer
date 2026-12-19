import { defineMiddleware } from 'h3'
import { requireAdmin } from '../utils/require-admin'

export default defineMiddleware(async (event) => {
  const path = event.url.pathname
  if (path === '/api/admin' || path.startsWith('/api/admin/')) {
    await requireAdmin(event)
  }
})
