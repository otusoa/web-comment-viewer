# LT だんまくん（CP-LT）

LTや勉強会で、参加者がブラウザから投稿したコメントを登壇者の画面に弾幕として重ねるアプリです。登壇者はタブや画面共有などして、プロジェクターなどに表示します。画面共有の映像は登壇者のブラウザ内で処理し、サーバーはコメントと開催状態を配信します。
1つの発表場を1人の管理者が運営し、同時に1人が登壇できます。

アカウントは管理者にのみ発行され、登壇者および参加者はアカウント登録を必要としません。管理者は、共通のPINコードによる入場制限を設定できます。

なお、このアプリは、元の [yuito-it/discord-comment-viewer](https://github.com/yuito-it/discord-comment-viewer) に着想をえて、学校の部で使う用に拡張しました。

## 特許について
本アプリは、株式会社ドワンゴが保有するコメント表示・配信に関する特許を考慮し、以下の設計方針を採用しています。

- 動画の配信や保存を行わず、画面キャプチャの映像はブラウザ内で処理します。
- コメントと動画の再生時間との関連付けを行いません。
- コメントの垂直方向の表示位置は乱数によって決定します。
  - コメント間の衝突判定、追いつき判定および重複回避のための表示位置制御を行いません。

なお、本記載は第三者の特許権を侵害しないことを保証するものではありません。

そして、本アプリは、LTや勉強会などにおけるリアルタイムなコミュニケーションを目的としています。
これらの設計方針は、今後の機能追加に際しても考慮するものとします。

## Dockerで起動する

Docker Composeを利用します。コマンドはすべてリポジトリのルートで実行してください。

### 1. 環境変数を用意する

初回は [設定例](.env.example) をルートの `.env` にコピーします。既にある場合はそのファイルを編集してください。

```powershell
Copy-Item .env.example .env
```

macOS・Linuxでは `cp .env.example .env` を使えます。

以下はホストの8080番で起動する例です。コピーしたファイルの `BETTER_AUTH_URL` を変更し、`HOST_PORT` を追加します。空欄の3項目を埋めてから起動してください。

```dotenv
HOST_PORT=8080
BETTER_AUTH_URL=http://localhost:8080
ADMIN_USERNAME=admin
ADMIN_PASSWORD=
BETTER_AUTH_SECRET=
VENUE_ENCRYPTION_KEY=
```

- `ADMIN_PASSWORD` に8〜128文字の管理者パスワードを設定します。
- `BETTER_AUTH_SECRET` と `VENUE_ENCRYPTION_KEY` には、それぞれ別のランダムな値を使います。次のコマンドを2回実行し、出力を1つずつ設定できます。

```sh
docker run --rm node:24-bookworm-slim node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

開催中のPINを再表示するには、保存時と同じ `VENUE_ENCRYPTION_KEY` が必要です。再起動や更新の際は鍵を引き継いでください。

### 2. ビルドして起動する

```sh
docker compose config --quiet
docker compose up -d --build
docker compose ps
```

[トップページ](http://localhost:8080/) を開きます。[稼働確認API](http://localhost:8080/api/health) が `{"status":"ok"}` を返せば、Nitroが応答しています。

| 操作 | コマンド |
| --- | --- |
| ログを追う | `docker compose logs -f server` |
| 環境変数の変更を反映 | `docker compose up -d` |
| コード更新後に再ビルド | `docker compose up -d --build` |
| コンテナを停止・削除 | `docker compose down` |

## Cloudflare Turnstile（任意）

ルートの `.env` で設定します。既定は無効です。

```dotenv
TURNSTILE_ENABLED=false
TURNSTILE_SITE_KEY=
TURNSTILE_SECRET_KEY=
```

有効にする場合はCloudflareでManagedウィジェットを作成し、使用するホスト名を登録します。両方のキーを設定して `TURNSTILE_ENABLED=true` にし、Composeなら `docker compose up -d --build` で反映します。秘密鍵はサーバー専用です。

管理者ログイン（`admin_login`）と新規入場（`room_entry`）で検証します。PIN不要・管理者免除時も対象です。検証失敗時は新規認証を止めます。有効な入場セッションでの再訪、投稿、WS再接続は既存の権限を使います。

Nitroの開発サーバー（`pnpm dev` または `pnpm server:dev`）では [公式テストキー](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) を利用できます。成功例はサイトキー `1x00000000000000000000AA`、秘密鍵 `1x0000000000000000000000000000000AA` です。開発時に両方がダミーキーの場合のみ、Cloudflareのテスト専用応答（example.com・action省略）を受け付けます。本番ビルドはテストキーを拒否します。有効時はどの環境でも両方のキーが必須です。

## 発表場を使う

1. **管理者** は [管理画面](http://localhost:8080/admin) に `ADMIN_USERNAME` と `ADMIN_PASSWORD` でログインします。「全般」で「開催開始」→「適用」と進み、確認ダイアログで確定します。
2. **管理者** はPIN認証が有効なら「入場用PIN」で6桁のPINを確認し、参加者に共有します。ログイン中の管理者はPIN入力を免除されます。
3. **登壇者** は [プレイヤー](http://localhost:8080/rooms/1/player) に入場し、画面共有で発表資料のウィンドウを選びます。プレイヤーを全画面表示すると、資料の上にコメントが流れます。
4. **参加者** は [コメント投稿画面](http://localhost:8080/rooms/1/post) から投稿します。手元で試す場合は別ブラウザやプライベートウィンドウを使うと、参加者のPIN入力も確認できます。
5. **管理者** は「全般」で「開催終了」→「適用」と進みます。登壇者と参加者の入場権限が失効し、画面共有が停止してコメント履歴が消えます。

### 同じLANのスマホやPCから開く

標準のCompose設定ではホストPCだけが接続できます。家庭内LANでも使う場合は、ルートの `.env` に次の2行を追加し、`LAN_IP` をホストPCのLAN側IPv4アドレスに合わせます。

```dotenv
LAN_IP=192.168.0.16
COMPOSE_FILE=compose.yaml;compose.lan.yaml
```

Windows以外ではファイルの区切りに `:` を使います。`docker compose up -d` で反映すると、[compose.lan.yaml](compose.lan.yaml) がlocalhostに加えて指定IPにも同じポートを公開し、HTTPとWebSocketの許可リストに追加します。コンテナの再作成時は接続が切れ、メモリ上のコメント履歴と登壇枠が消えます。

`HOST_PORT=8080` の例では、同じネットワークの端末から `http://192.168.0.16:8080/rooms/1/post` を開けます。IPが変わったら `LAN_IP` を更新して再度反映してください。LAN側のHTTP接続では画面共有に制約があるため、登壇者はホストPCのlocalhost、またはHTTPSで利用してください。

### 運用時の挙動

| 項目 | 動作 |
| --- | --- |
| コメント | 最大25文字。空白のみは不可。IPと入場セッションの組み合わせごとに1秒に1件まで |
| PIN | IPとブラウザCookieの組み合わせごとに5回失敗すると5分間制限。再生成・認証の再有効化で既存の入場権限が失効 |
| 登壇枠 | 通信切断時は3秒間隔で再接続。復帰猶予は最長30秒。明示退出・強制退室時は即時解放 |
| SQLite | 開催設定、暗号化したPIN、認証・入場セッション、PIN試行状態を保存 |
| メモリ | 最新100件のコメント、接続、登壇枠を保持。サーバー再起動時に消えるため、単一インスタンスで運用 |

Composeでは名前付きボリューム `sqlite` の `/data/cp-lt.sqlite` を使います。通常のコンテナ再作成ではボリュームを再利用します。`docker compose down -v` は保存したDBも削除します。

## ローカル開発

Node.js 24系とpnpm 12.16.1を使います。ルートの `.env` に上記の認証情報を設定し、開発時のブラウザURLに合わせます。Dockerと開発環境を併用する場合は、次のように両方のオリジンを登録できます。

```dotenv
HOST_PORT=8080
BETTER_AUTH_URL=http://localhost:8080
ADDITIONAL_TRUSTED_ORIGINS=http://localhost:5173
```

```sh
pnpm install --frozen-lockfile
pnpm dev
```

[開発画面](http://localhost:5173/) を開きます。Viteが `/api` と `/ws` をNitro（3000番）へ転送します。SQLiteの既定の保存先は `apps/server/data/cp-lt.sqlite` です。起動時にマイグレーションと管理者情報の同期を行います。

### コマンド

| コマンド | 内容 |
| --- | --- |
| `pnpm web:dev` / `pnpm server:dev` | Vite / Nitroを個別に起動。どちらも `--host` 付き |
| `pnpm typecheck` | Web、サーバー、共有型、テストを型チェック |
| `pnpm build` | Vueをビルド後、Nitroの `apps/server/.output` に統合 |
| `pnpm test` | 本番ビルド後にVitestを実行 |
| `pnpm exec vitest run` | 直近のビルドを使ってテストのみ実行 |
| `pnpm db:auth:generate` | Better Authのスキーマを生成 |
| `pnpm db:generate` / `pnpm db:migrate` | Drizzleのマイグレーションを生成 / 適用 |
| `pnpm db:studio` | Drizzle Studioを起動 |

[統合テスト](tests/production.test.mts) は一時DBと空きポートでNitroを起動し、画面配信、入場、投稿、WebSocket、権限失効を確認します。[登壇枠のテスト](tests/presenter-slot.test.ts) は仮想タイマーで復帰期限を検証します。

### 環境変数

Composeはルートの `.env` を読み、[compose.yaml](compose.yaml) の `environment` にある値をコンテナへ渡します。ローカルのNitroとDrizzleは、プロセス環境変数、`apps/server/.env`、ルートの `.env` の順に設定を優先します。

| 変数 | 用途・制約 |
| --- | --- |
| `HOST_PORT` | Composeのホスト側ポート。省略時は3000。コンテナ内は3000固定 |
| `BETTER_AUTH_URL` | ブラウザからアクセスする基本オリジン。スキーム・ホスト・ポートを合わせる |
| `ADDITIONAL_TRUSTED_ORIGINS` | HTTPとWebSocketで追加許可するオリジンをカンマ区切りで指定 |
| `BETTER_AUTH_SECRET` | Better Auth用の秘密値。32文字以上 |
| `VENUE_ENCRYPTION_KEY` | PIN暗号化用の鍵。16進数64桁 |
| `ADMIN_USERNAME` | 管理者ID。英数字、ピリオド、アンダースコアで3〜30文字 |
| `ADMIN_PASSWORD` | 管理者パスワード。変更を起動時に同期し、既存の管理者セッションを失効 |
| `ADMIN_SESSION_EXPIRES_IN` | 管理セッションの有効期間。既定43200秒 |
| `ADMIN_SESSION_UPDATE_AGE` | セッション更新間隔。既定3600秒。有効期間より短く設定 |
| `DATABASE_URL` | ローカルのSQLite接続先。相対パスは `apps/server` が基準。Composeでは固定 |
| `LOG_LEVEL` | Pinoのログレベル。Composeで使う場合は `environment` に追加 |
| `CLOUDFLARE_ORIGIN_SECRET` | Cloudflare と共有するサーバー専用の秘密値（任意） |

## Cloudflare と Railway での接続元 IP 判定

1. Railway の `BETTER_AUTH_URL` を公開 URL（例 `https://lt.example.com`）に合わせ、Cloudflare で対象ドメインのプロキシを有効にする。
2. `openssl rand -hex 32` などで環境ごとに秘密値を生成し、Railway のサーバー変数 `CLOUDFLARE_ORIGIN_SECRET` に保存する。ブラウザ用の変数やログには含めない。
3. Cloudflare の [Request Header Transform Rules](https://developers.cloudflare.com/rules/transform/request-header-modification/) で対象ホストだけに適用するルールを作る。例は `(http.host eq "lt.example.com")`。リクエストの `X-Origin-Secret` を **Set static** で同じ秘密値に上書きする。変更時は両方を更新する。
4. 公開 URL で管理者ログインとコメント投稿を確認する。同じ Wi-Fi で別々に入場した端末が同時に投稿でき、同じ IP で入場 Cookie を共有するタブから 1 秒未満に再投稿すると HTTP 429 になることを確認する。管理者ログインの制限は IP 単位のまま。

投稿制限と認証では、秘密値が設定済みでヘッダーと一致した場合に限り、[CF-Connecting-IP](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip) の単一の IPv4 または IPv6 を使う。未設定・不一致・ヘッダー欠落・不正な IP の場合は Nitro への直接の接続元を使う。ローカルと LAN では空欄でよい。

従来の `TRUSTED_PROXY_IP` と `TRUST_CF_CONNECTING_IP` は廃止。転送元の判定に `X-Forwarded-For` は使わない。直接アクセスは遮断されないため、不要な Railway 公開ドメインは削除する。設定が一致しないと複数の利用者が同じプロキシ IP として制限されることがある。

## トラブルシューティング

| 症状 | 確認すること |
| --- | --- |
| `required variable ADMIN_PASSWORD is missing a value` | ルートの `.env` で必須項目を埋め、`docker compose config --quiet` で確認 |
| ポートが使用中 | Composeでは `HOST_PORT` を空きポートに変更し、許可するオリジンも更新。開発時はNitroの3000番を確保 |
| 入場時に403 | `PIN_REQUIRED` はPIN入力待ち。入力画面に進まない場合はブラウザのURLと許可オリジンを照合 |
| 画面共有を開始できない | 画面共有に対応したブラウザでHTTPSまたはlocalhostから開き、共有を許可 |
| 登壇者が入室中と表示される | 管理画面の「状態」で接続・復帰待ちを確認。必要に応じて強制退室を実行 |

## リリース

[Release Please](https://github.com/googleapis/release-please-action) が `main` への push 時にコミットを集計し、リリース対象の変更があればリリース PR を作成・更新します。
Squash マージする場合は、マージ後のコミットタイトルに `fix:`（パッチ）、`feat:`（マイナー）、`feat!:`（破壊的変更、メジャー）などを使います。`chore:` だけでは通常 PR は作成されません。

導入時の `1.0.0` を起点とし、初回は `release-please-config.json` の `bootstrap-sha` より後の変更を対象にします。
リリース PR で `CHANGELOG.md` とルート・web・server・shared のバージョンを確認し、マージすると `vX.Y.Z` タグと GitHub Release が作成されます。npm への公開は行いません。

PR 作成が権限エラーになる場合は、GitHub の Settings → Actions → General → Workflow permissions で **Allow GitHub Actions to create and approve pull requests** が有効か確認してください。

## ライセンス

本ソフトウェアはMIT Licenseのもとで公開しています。著作権表示、許諾条件および免責事項は [LICENSE](LICENSE) を参照してください。外部ライブラリには、それぞれのライセンスが適用されます。

開発サーバー起動時とビルド時に、[生成スクリプト](apps/web/scripts/generate-licenses.ts) が `pnpm -r licenses list --prod --json` を実行します。Web・サーバーの直接依存と間接依存を名前とバージョンでまとめ、同梱の著作権表示・ライセンス本文を `apps/web/public/licenses.json` に出力します。生成物はGit管理対象外です。

`/pub/license` から検索・閲覧できます。依存を変更したら開発サーバーを再起動するか、再ビルドしてください。OS別の依存により収集結果は異なります。本文や種別が欠ける場合はビルドログの `[licenses]` 警告と配布元を確認してください。

本体はルートの `package.json` の `license` と、ルートに置いた `LICENSE` や `NOTICE` などを参照します。

## ディレクトリ構成

- [apps/web](apps/web) — Vue 3、Vite、Vue Router、XP.css。共通の配色とフォントは [theme.scss](apps/web/src/styles/theme.scss) で管理
- [apps/server](apps/server) — Nitro 3、H3、CrossWS、Better Auth、Drizzle、SQLite
- [packages/shared](packages/shared/src/index.ts) — APIとWebSocketの共有型
- [tests](tests) — Vitestによる統合テストと単体テスト
- [Dockerfile](Dockerfile) — VueとNitroをビルドし、実行用イメージに成果物とマイグレーションを配置
