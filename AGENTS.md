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

## Non-goals

複数ルーム、動的ルーム管理、認証・権限、NGワード、モデレーション、データベース、デザイン刷新、表示設定追加、映像のサーバー配信、分散構成は対象外。

# コミットメッセージの作成ルール

コミットメッセージの生成を依頼された場合は、変更内容を確認したうえで、Conventional Commits形式の候補を1つだけ日本語で出力してください。依頼がない限り、コミットの作成・実行やChangelogenの実行は行わないでください。

出力は次の1行と、必要に応じた詳細行だけにしてください。前置き、確認質問、コードブロックは不要です。

## 形式

```text
<type>(<scope>): <変更内容>
```

- `type` は変更内容に最適なものを1つ選ぶ
- `scope` は対象の機能・パッケージ・ファイル名を簡潔に書く。不要なら省略する
- 変更内容は日本語で、命令形ではなく「何を変更したか」を短く書く。また体言止めに近い書き方にして
- 1行目は72文字以内を目安にし、末尾に句点を付けない
  - 2行目以降は、必要に応じて変更の目的や影響を簡潔に書く（複数行可、できれば最初の一行を除く、数段落（2から3）ぐらいで構成して、内容が薄かったら省略して構わない）
- 実装の詳細や推測は書かず、変更の目的と影響を優先する

変更内容が判断できない場合は、先に作業ツリーと直近の差分を確認してください。それでも判断できない場合だけ、必要な情報を簡潔書いてください。

## 種類

`feat` 機能追加、`fix` バグ修正、`refactor` リファクタリング、`docs` ドキュメント、`style` スタイル変更、`test` テスト、`build` ビルド、`ci` CI、`perf` パフォーマンス改善、`types` 型定義、`chore` その他の保守

## 例

```text
feat(button): 無効状態のスタイルを追加
fix(useLism): 属性名の変換ミスを修正
refactor(core): アダプターの型定義を整理
types(core): LismUI-Vueの型定義を追加
docs: LismCSSの導入手順を更新
test: Buttonコンポーネントの状態を追加検証
chore(deps): lism-cssを更新
```

破壊的変更がある場合は、`!` または本文の `BREAKING CHANGE:` で明示してください。複数の変更がある場合は、最も重要な変更をtypeと要約に反映してください。