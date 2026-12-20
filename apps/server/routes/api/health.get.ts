import { defineHandler } from 'h3'
import type { HealthResponse } from 'shared'

export default defineHandler((): HealthResponse => ({ status: 'ok' }))
