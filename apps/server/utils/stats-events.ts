import { EventEmitter } from 'node:events'

const events = new EventEmitter()
let pending = false

export function onStatsChange(listener: () => void) {
  events.on('change', listener)
  return () => events.off('change', listener)
}

export function statsChanged() {
  // 開催終了など複数の変更が同時に起きる操作では、確定した状態を一度だけ配信する。
  if (pending) return
  pending = true
  queueMicrotask(() => {
    pending = false
    events.emit('change')
  })
}
