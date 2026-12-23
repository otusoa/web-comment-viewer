import type { ServerOptions } from 'node:http'
import type { ListenOptions } from 'node:net'

export default {
  node: {
    // 一斉投稿で新しい接続が集中しても、受け付けるまで OS 側で待てるようにする。
    backlog: 2048,
    // スライドを見てから次に投稿するまで、同じ HTTP 接続を再利用できるようにする。
    keepAliveTimeout: 30_000,
  } satisfies ListenOptions & ServerOptions,
}
