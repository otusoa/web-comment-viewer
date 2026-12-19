# Codex向け実装ブリーフ

## *Abstract*

*CP-LT is a faithful functional port of* [*yuito-it/discord-comment-viewer*](https://github.com/yuito-it/discord-comment-viewer) *from React/Next.js and Express/Socket.IO to Vue 3/Vite and standalone Nitro/H3/CrossWS. Remove all Discord-specific functionality. Preserve the working single-room workflow, screen capture, fullscreen player, web comment submission and scrolling comment overlay. Do not redesign the product or implement future features during this phase.*

## 背景・企画意図

移植元はイベントで登壇者の画面に視聴者のコメントを重ねるアプリである。開発者はVue・TypeScript・Nitroに比較的習熟しているため、既存のユーザー体験を保ちながら技術基盤を変更する。移植完了後に汎用化を検討するが、現段階では新規プロダクトの全面設計を行わない。

## 実装担当者への指示

* 最初に移植元のソースコードと作業対象リポジトリの現状を確認する。既存の変更を無断で上書きしない。
* 親ページの確定仕様を優先する。本ページは実装向けの補足であり、矛盾や重大な不明点は担当者に確認する。
* 元コードの利用・改変・再配布の許諾は未確認。直接コピーする前に確認する。
* Discord Bot、Discord SDK、トークン設定、チャンネル監視を移植しない。
* 未確定の機能を独断で追加しない。依存関係のバージョンや具体的なAPIパスなどは互換性を確認して決定し、記録する。

## Source mapping

| 移植元 | 移植先・責務 |
|-----|--------|
| pages/index.jsx | Vueのトップページ。利用可能な単一ルームへの導線 |
| pages/rooms/1/post.jsx | コメント投稿画面 |
| pages/rooms/1/player.jsx | 画面キャプチャ、全画面、コメント受信・表示 |
| pages/how/index.jsx | 使い方ページ |
| components/DanmakuComments.jsx | Vue弾幕コンポーネント。CSS Animationへ変更 |
| api/server.js | NitroのHTTP API、コメントストア、CrossWS配信 |
| api/discord.js | 移植しない  |
| styles/globals.css | 共通SCSSおよびScoped SCSS |

元のトップページには7ルームの定義があるが、実際のページと有効なAPIはルーム1のみ。無効な6ルームは移植対象外。

## Architecture and constraints

* pnpm Workspace: apps/web、apps/server、packages/shared。全アプリコードはTypeScriptを基本とする。
* Vue 3 + Vite + Vue Router、SCSS + Scoped CSS。
* Standalone Nitro + H3 + CrossWS。開発時はViteプロキシでHTTPとWebSocketを転送する。
* 本番はVueの静的成果物をNitroから配信する単一Dockerコンテナ。SPAルートへの直接アクセスに対応し、APIやWebSocketをSPAフォールバックで上書きしない。
* サーバーは単一インスタンス、インメモリ。映像はサーバーへ送信しない。
* Nitro/CrossWSの実際のバージョンに適合する公開APIを確認する。HTTPハンドラーからWebSocket購読者への配信経路を実際に検証する。

## Functional contract

| 項目  | 要件  |
|-----|-----|
| 投稿  | HTTP POST。正常なコメントを保存し配信する |
| 履歴  | HTTP GET。最新100件を保持し古い順に削除 |
| コメント | id、text、createdAtを共有型で定義する案。IDは衝突しないようにする |
| 入力  | 最大200文字、空白のみ拒否、クライアント・サーバー双方で検証 |
| Rate Limit | 同一IPから1秒に1回。信頼できるプロキシ設定を考慮 |
| 配信  | WebSocketで新規コメントを配信 |
| 再接続 | 3秒間隔・無制限。接続状態を表示しキャプチャを維持 |
| 履歴の再生 | 切断中のコメントを弾幕として再生しない |
| 描画  | CSS transform/keyframesで右から左へ。縦位置ランダム、animationendで削除 |
| キャプチャ | getDisplayMedia、MediaStream、Fullscreen API |
| UI  | 元の画面構成・操作性・暫定デザインを維持 |

数値は暫定値。APIパス、エラー形式、イベント名、ID形式は未確定であり、共有型と実装に整合する最小構成を提案する。HTMLは解釈せずテキストとして描画する。

## Implementation order


1. 作業リポジトリと移植元の確認、pnpm Workspaceと各アプリの初期化。
2. 共有型、コメントストア、HTTP API、入力検証、Rate Limit、WebSocket配信。
3. Vue Router、トップ・投稿・プレイヤー・使い方画面。
4. 画面キャプチャ、全画面、弾幕描画、接続状態・再接続。
5. 本番静的配信、Docker、README、動作検証。

## Acceptance criteria

- [ ] pnpmで依存関係を導入でき、開発環境と本番ビルドが起動する。
- [ ] 投稿画面から送信したコメントが別ブラウザのプレイヤーにリアルタイム表示される。
- [ ] 画面キャプチャ映像の上に弾幕が表示され、全画面表示できる。
- [ ] キャプチャ終了や画面離脱時に不要なMediaStream・タイマー・接続を解放する。
- [ ] 不正入力と投稿頻度超過をサーバーが拒否し、履歴が100件を超えない。
- [ ] WebSocket切断後に再接続でき、キャプチャが維持される。
- [ ] コメントのHTMLが実行されず、描画終了後にDOMから削除される。
- [ ] Docker単一コンテナでHTTP・WebSocket・SPAが動作する。
- [ ] Discord依存が残っていない。
- [ ] 実行した検証、未検証事項、仕様からの差異を報告する。

## Non-goals

複数ルーム、動的ルーム管理、認証・権限、NGワード、モデレーション、データベース、デザイン刷新、表示設定追加、映像のサーバー配信、分散構成は対象外。

## 作業上の留意点

画面キャプチャはHTTPSまたはlocalhost等のセキュアコンテキストとユーザー操作を必要とする。共有IPでのRate Limitはイベント会場の参加者にも影響し得る。プロキシ配下のIP判定を無条件に転送ヘッダーへ依存させない。サーバー再起動で履歴が消失する。

本ページは実装開始前のブリーフであり、実装済み・検証済みであることを意味しない。追加した受入基準や具体的な実装上の注意点は既存仕様を検証可能にするための補足であり、新規機能の承認ではない。