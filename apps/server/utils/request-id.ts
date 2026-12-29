import { randomUUID } from 'node:crypto'
import type { HTTPEvent } from 'h3'

export function initializeRequestId(event: HTTPEvent) {
  try {
    const context = event.req.context ??= {}
    // クライアントのヘッダーや本文は参照せず、同じリクエストでは再生成しない。
    context.requestId ??= randomUUID()
  } catch { /* 識別子の生成失敗でHTTP処理を停止しない。 */ }
}

declare module 'h3' {
  interface H3EventContext {
    requestId?: string
  }
}
