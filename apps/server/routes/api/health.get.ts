import { defineEventHandler } from 'h3'
import type { HealthResponse } from 'shared'

export default defineEventHandler((): HealthResponse => ({ status: 'ok' }))
