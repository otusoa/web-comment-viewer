
# LT だんまくん（CP-LT）

LT だんまくん（CP-LT）は、参加者がブラウザから投稿したコメントを、登壇者の発表画面にリアルタイムで重ねて表示するWebアプリケーションです。

対面イベントはもちろん、Zoomなどを使用したオンラインLTやハイブリッドイベントにも対応します。

登壇者・参加者ともに専用ソフトウェアのインストールやアカウント登録は必要ありません。ブラウザから発表場にアクセスするだけで利用できます。

> **注意**
>
> 本アプリは、発表資料とコメントを重ねて表示するためのツールです。
> 動画・音声の配信機能は備えていません。
> オンラインイベントでの発表映像の配信には、Zoomなどの外部サービスを使用してください。

[利用ガイド](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/5yip55so44ks44kk44oj-m1p3xTZuHc) ・ [導入・運用ガイド](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/5bco5ywl44o76ygl55so44ks44kk44oj-9Q6bdKpc4U) ・ [GitHub Releases](https://github.com/otusoa/web-comment-viewer/releases)

## 主な特徴

### ブラウザだけで完結

登壇者も参加者も、専用のデスクトップアプリケーションをインストールする必要がありません。

参加者はスマートフォンからコメントを投稿でき、登壇者はPCのブラウザで発表資料を画面収録し、コメントを重ねて表示できます。

### リアルタイムな弾幕表示

投稿されたコメントは登壇者のWebSocketにだけ配信され、プレイヤー上を右から左へ流れます。
参加者の投稿画面ではコメントを表示しないため、参加者のWebSocketは開催終了や再認証の通知に使用します。
入場済みのセッションで利用できるコメント履歴APIの仕様は変わりません。

コメントは最大25文字で、あらかじめ用意された定型文からも投稿できます。

### 画面収録・ミラーリング

登壇者のブラウザで発表資料の画面収録を行い、その映像にコメントを重ねて表示します。

画面収録した映像はブラウザ内で処理され、CP-LTのサーバーには送信されません。

画質の調整、共有先の選択、再共有などの操作にも対応しています。

### 小窓による表示補助

対応ブラウザでは、画面収録した映像を小窓に表示できます。

発表資料を操作する際にプレイヤーが背面へ隠れることで生じる描画制限を軽減するため、発表中は小窓を常時表示しておくことを推奨します。

ただし、ブラウザやOSによって動作が異なるため、画面収録の停止を完全に防ぐものではありません。

### macOSでのPWA利用

macOSで画面共有を行う場合は、LTだんまくんをPWAとしてインストールして利用することを強く推奨します。通常のブラウザでは、発表資料を全画面表示した際などにコメント映像の更新が停止する場合があり、PWAでの利用により回避できる場合があります。ただし、すべての環境で問題が解消することを保証するものではありません。

Safariではメニューバーの「ファイル」から「Dockに追加」、Chromeではメニューの「アプリをインストール」または「ページをアプリとしてインストール」、Edgeではメニューの「アプリ」から「このサイトをアプリとしてインストール」を選びます。Firefox（macOS版）には標準のPWAインストール機能がありません。対応ブラウザでは、アプリ内の案内から直接インストールできる場合もあります。

インストール後はブラウザのページをそのまま使わず、Dockなどに追加されたLTだんまくんのアプリを起動し、そのアプリから登壇してください。ブラウザによってはインストール完了の通知が表示されないため、必ずアプリを起動し直してください。インストールは任意で、通常のブラウザからの登壇も引き続き利用できます。オフライン利用には対応していません。

### 発表場の管理

管理者は専用の管理画面から、以下の操作を行えます。

- 発表場の開催開始・終了
- 入場用PIN認証の有効化・無効化
- 入場用PINの確認・再生成
- 登壇者の接続状態の確認
- 登壇者の強制退室
- 接続数やコメント保持件数の確認

登壇者・参加者はアカウント登録不要で、必要に応じて共通の6桁のPINを入力して入場します。

### セルフホスト対応

DockerによるセルフホストやRailwayへのデプロイに対応しています。

本番ビルドでは、Web画面・API・WebSocketを単一のNitroサーバーから提供します。

SQLiteを使用するため、外部のデータベースサーバーを別途用意する必要はありません。

## 利用シーン

| 開催形式 | 発表の表示方法 | コメントの投稿 |
| --- | --- | --- |
| 対面 | プロジェクターや会場スクリーンに表示 | スマートフォンなどから投稿 |
| オンライン | Zoomなどでプレイヤーの画面を共有 | 会議アプリとは別にブラウザから投稿 |
| ハイブリッド | 会場スクリーンとオンライン会議で共有 | 各参加者の端末から投稿 |

### オンラインLTでの利用例

1. 管理者が発表場を開催し、参加URLを案内します。
2. 登壇者がブラウザからプレイヤーを開き、発表資料を画面収録します。
3. 登壇者がZoomなどで、コメントを重ねたプレイヤーの画面を共有します。
4. 参加者がコメント場から感想や反応を投稿します。
5. 投稿されたコメントがプレイヤー上にリアルタイムで表示されます。

オンライン会議の参加方法や画面共有の仕組みを変更する必要はありません。

複数の登壇者がいる場合も、前の登壇者が退出してから次の登壇者が入室することで、同じ発表場を継続して利用できます。

## なぜWebアプリケーションなのか

CP-LTは、**登壇者の負担をできるだけ減らし、LTの運営を簡単にすること**を目的として開発しています。

LTでは、登壇者が発表資料の準備だけでなく、画面共有や音声などの設定も行う必要があります。

コメント表示のために専用ソフトウェアのインストールや追加の環境構築を求めることは、登壇者と運営の双方に負担を生じさせます。

そこで、CP-LTでは次の方針を重視しています。

- **インストール不要**：ブラウザから直接利用できる
- **OSへの依存を抑える**：特定のデスクトップOS専用にしない
- **参加の容易さ**：URLを共有するだけで利用を開始できる
- **運営負担の軽減**：登壇者ごとの環境構築を最小限にする
- **既存の運営方法との両立**：Zoomなどを使用したLTの進行方法を維持する
- **保守の容易さ**：クライアントごとにソフトウェアを更新する必要がない

一方で、ブラウザの画面収録APIにはOSやブラウザ固有の制約があります。

CP-LTでは、画面収録の動作確認、小窓表示、再共有などの機能を用意し、これらの制約による影響を軽減することを目指しています。

## 基本的な使い方

CP-LTには、管理者・運営者・共同ホスト・登壇者・参加者の5つの利用方法があります。

| 役割 | 主な機能 | アカウント |
| --- | --- | --- |
| 管理者 | 運営者の管理、開催管理、入場制限、接続状態の確認 | 必要 |
| 運営者 | 開催管理、入場制限、共同ホストの招待、接続状態の確認 | 必要 |
| 共同ホスト | 開催の進行、招待、登壇者の強制退室、状態の確認 | 不要 |
| 登壇者 | 画面収録、弾幕表示 | 不要 |
| 参加者 | コメント投稿、定型文の送信 | 不要 |

1つの発表場につき、同時に利用できる登壇枠は1つです。

### 1. 管理者が開催する

`/admin` にアクセスし、管理者IDとパスワードでログインします。

管理画面の「全般」から開催を開始し、必要に応じて入場用PINを参加者へ共有します。

開催状態やPIN認証の設定変更には「適用」による確定が必要です。

#### 運営者に開催を任せる

管理者は「運営者」タブで招待URLを発行し、本人だけに共有します。有効期間は1時間・6時間・24時間（既定）・3日・7日から選べます。有効な未使用URLは最大10件です。URLを表示できるのは発行時だけです。紛失した場合は失効させて再発行してください。

招待された人はURLを開き、ユーザー名・表示名・パスワードを登録してから `/admin/login` の「管理者・運営者」でログインします。ユーザー名は変更できません。「アカウント」で表示名やパスワードを変更できます。パスワードを忘れた場合は管理者に再設定URLの発行を依頼してください。再設定URLは最新の1件だけが1時間有効です。どちらのURLも1回限りで、ページを再読み込みした場合は元のURLを開き直してください。

管理者は運営者の停止・停止解除・全セッション失効・完全削除ができます。停止すると再設定URLも失効します。停止解除後は再ログイン、完全削除後の再登録には新しい招待が必要です。

#### 共同ホストに進行を任せる

1. 管理者が「共同ホスト」で有効期間を選び、専用PINを発行します。1・6・12・24時間は開催前から選べます。開催中は「この開催が終了するまで」も選べます。
2. 「招待」から共同ホスト用の招待文をコピーし、運営を任せる相手だけに共有します。
3. 招待された人は `/admin/login` で「共同ホスト」を選び、12文字の専用PINを入力します。管理者との切り替えにはログアウトが必要です。

共同ホストは開催の開始・終了、入場用PINの確認、登壇者・参加者の招待、登壇者の強制退室ができます。入場用PINの再生成や認証設定の変更、共同ホストの招待は管理者・運営者が行えます。管理者・運営者・共同ホストは開催中の入場用PIN入力を省略できます。

「この開催が終了するまで」を選ぶと、開催終了時に専用PINが失効し、共同ホスト全員がログアウトします。次の開催では使えません。時間指定の場合は開催終了後も期限まで有効です。どちらも管理者のログアウトでは失効しません。

漏えい時は管理者・運営者がすぐに再生成または失効してください。どちらも即時に反映され、共同ホスト全員がログアウトします。管理者・運営者・共同ホストの認証が失効すると、入場用PINを免除された本人の参加・登壇接続も切断されます。通常のPIN入力やPIN無効時の入場は維持されます。

### 2. 登壇者が発表する

トップページの「登壇者」から入室し、画面収録を開始します。

発表資料のブラウザタブ、ウィンドウ、または画面全体を選択すると、プレイヤーに映像が表示されます。

コメントが投稿されると、プレイヤーの映像上に弾幕として表示されます。

オンラインLTでは、このプレイヤーをZoomなどの画面共有対象に選択します。

画面収録にはHTTPSまたはlocalhostでのアクセスと、ブラウザ・OSの画面共有権限が必要です。

### 3. 参加者がコメントを投稿する

トップページの「コメント場」から入場します。

PIN認証が有効な場合は、管理者から案内された6桁のPINを入力します。

コメントを入力して送信ボタンまたはEnterキーを押すと投稿できます。改行するにはShift+Enterを押します。定型文ボタンからも投稿できます。

コメント投稿画面では、発表映像や弾幕の視聴はできません。会場スクリーンや外部の会議アプリから確認してください。

### 4. 開催を終了する

すべての発表が終わったら、管理者が開催を終了します。

開催終了時には、入場権限の失効、登壇枠の解放、コメント履歴および入場用PINの削除が行われます。

詳しい操作方法は、以下を参照してください。

- [参加者向けガイド](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/5yc5yqg6icf5zcr44gr-aTDvVmSOam)
- [登壇者向けガイド](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/55m75aoh6icf5zcr44gr-j9Oxigy35F)
- [管理者向けガイド](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/566h55cg6icf5zcr44gr-tkZ82X3jEw)

## クイックスタート

Dockerを使用すると、ローカル環境でCP-LTを試せます。

### 動作要件

- Git
- Docker
- Webブラウザ

ローカルでDockerから起動する場合、ホスト側にNode.jsやpnpmをインストールする必要はありません。

### 1. リポジトリを取得する

```sh
git clone https://github.com/otusoa/web-comment-viewer.git
cd web-comment-viewer
```

### 2. 環境変数を設定する

リポジトリのルートにある`.env.example`を`.env`としてコピーし、ローカルDocker用に設定します。

```sh
cp .env.example .env
```

Windows PowerShellでは、次のコマンドを使用できます。

```powershell
Copy-Item .env.example .env
```

`.env`の内容を以下のように設定してください。

```dotenv
BETTER_AUTH_URL=http://localhost:8080

ADMIN_USERNAME=admin
ADMIN_PASSWORD=

BETTER_AUTH_SECRET=
VENUE_ENCRYPTION_KEY=

DATABASE_URL=file:/data/cp-lt.sqlite

TURNSTILE_ENABLED=false
```

`ADMIN_PASSWORD`には8〜128文字のパスワードを設定します。

`BETTER_AUTH_SECRET`と`VENUE_ENCRYPTION_KEY`には、それぞれ異なるランダムな秘密値を設定してください。

次のコマンドを2回実行すると、32バイトのランダム値を16進数64桁で生成できます。

```sh
docker run --rm node:24-bookworm-slim node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

生成した値はGitにコミットせず、安全に保管してください。

### 3. コンテナを起動する（Docker Compose / Docker単体）

GitHub Container Registry（GHCR）のビルド済みイメージを利用すると、手元でのビルドなしに起動できます（`linux/amd64`・`linux/arm64` 対応）。

#### Docker Compose で起動する場合

```sh
docker compose pull
docker compose up -d
```

- イメージのタグは `.env` や環境変数 `CP_LT_IMAGE_TAG`（既定値 `latest`）で変更できます。本番環境では `CP_LT_IMAGE_TAG=1.10.1` のようにバージョンを固定することを推奨します。
- ホスト側ポートは `CP_LT_PORT`（既定値 `8080`）で変更できます。リバースプロキシ背後でローカルホストのみに公開する場合は `CP_LT_PORT=127.0.0.1:8080` のように指定できます。
- 停止・削除する場合は `docker compose down` を実行します（`-v` を付けない限り SQLite データは保持されます）。

#### Docker 単体で起動する場合（GHCRイメージ）

```sh
docker volume create cp-lt-local-data
docker pull ghcr.io/otusoa/web-comment-viewer:1.10.1
docker run -d \
  --name cp-lt-local \
  --restart unless-stopped \
  --env-file .env \
  -p 127.0.0.1:8080:3000 \
  -v cp-lt-local-data:/data \
  ghcr.io/otusoa/web-comment-viewer:1.10.1
```

#### ローカルでDockerイメージをビルドして起動する場合

ソースコードから直接ビルドしたい場合は、以下を実行します。

```sh
docker build -t cp-lt:local .
docker volume create cp-lt-local-data
```

```sh
docker run -d \
  --name cp-lt-local \
  --env-file .env \
  -p 127.0.0.1:8080:3000 \
  -v cp-lt-local-data:/data \
  cp-lt:local
```

Windows PowerShellでは、1行で実行することもできます。

```powershell
docker run -d --name cp-lt-local --env-file .env -p 127.0.0.1:8080:3000 -v cp-lt-local-data:/data cp-lt:local
```

起動後、ブラウザで以下にアクセスします。

**http://localhost:8080/**

稼働確認APIは以下です。

**http://localhost:8080/api/health**

正常に応答している場合、次のJSONが返されます。

```json
{"status":"ok"}
```

### 4. 動作を確認する

1. `http://localhost:8080/admin`を開く
2. 管理者アカウントでログインする
3. 発表場を開催する
4. 登壇者画面で画面収録を開始する
5. 別ブラウザなどからコメントを投稿する
6. プレイヤーにコメントが表示されることを確認する
7. 管理画面から開催を終了する

### コンテナの操作

#### Docker Compose

```sh
# ログを確認
docker compose logs -f cp-lt

# 停止
docker compose stop cp-lt

# 再開
docker compose start cp-lt

# 停止済みのコンテナを削除
docker compose rm cp-lt
```

データは Compose のボリューム `cp-lt-data` に保存されます。

#### Docker 単体

```sh
# ログを確認
docker logs -f cp-lt-local

# 停止
docker stop cp-lt-local

# 再開
docker start cp-lt-local

# コンテナを削除
docker rm cp-lt-local
```

データは`cp-lt-local-data`に保存されます。

コンテナを再作成する場合は、同じVolumeを指定してください。

ローカルLANでの利用方法や、環境変数の詳細は以下を参照してください。

- [クイックスタート](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/44kv44kk44od44kv44k544k44o844oi-XaqRhNHMQ3)
- [システム要件](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/44k344k544og44og6kab5lu2-tCTivU42xM)
- [環境変数・設定](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/huan-jing-bian-shu-she-ding-YOr0P8c8HB)

## 本番環境への導入

CP-LTはDockerやRailwayなどの環境で運用できます。

本番環境では、以下の要件を満たしてください。

| 項目 | 要件 |
| --- | --- |
| HTTPS | 公開URLではHTTPSを使用 |
| インスタンス数 | 1インスタンス |
| データベース | SQLite |
| 永続ストレージ | `/data`を永続化 |
| WebSocket | `/ws`への接続を転送 |
| 稼働確認 | `/api/health` |
| 秘密鍵 | 再デプロイ後も同じ値を保持 |

本番環境では、`BETTER_AUTH_URL`を実際の公開HTTPSオリジンに設定してください。

### Dockerによる運用

Dockerで本番環境を構築する場合は、GHCRの公開イメージ（`ghcr.io/otusoa/web-comment-viewer:<バージョン>`）を利用し、永続Volumeを用意してHTTPSリバースプロキシの背後で運用することを推奨します。

- 本番環境では `1.10.1` のように**バージョンを固定**してください。
- 公開イメージはPublicのため、Pull時に認証情報は不要です。
- SQLiteのデータはコンテナ内の `/data` に保存されるため、名前付きVolumeを割り当てて永続化してください。
- リバースプロキシ（CaddyやNginxなど）はWeb画面、API、WebSocketを同じ公開オリジンで提供し、`/ws` へのWebSocketアップグレードを適切に処理する必要があります。

#### アップデート（Docker Compose の場合）

`CP_LT_IMAGE_TAG` を固定している場合はバージョンを更新し、`latest` を利用している場合はそのまま最新イメージを取得してコンテナを再作成します（SQLiteのVolumeと `.env` の秘密鍵は維持されます）。

```sh
docker compose pull
docker compose up -d
```

> 通常のアップデートでは `docker compose down -v` など Volume の削除を伴う操作を行わないでください。

`/api/health` が `{"status":"ok"}` を返すことを確認してください。

#### バックアップとロールバック

DBマイグレーションによる後方互換性が保証されない場合もあるため、アップデート前にSQLiteファイルをバックアップすることを推奨します。

CP-LT は SQLite の WAL モードを使用しています。強制終了などの後は、コンテナを停止していてもコミット済みの変更が `cp-lt.sqlite-wal` に残ることがあります。コンテナの停止を確認し、同じデータを使うプロセスがない状態で、`/data` の内容を新しいバックアップ先へまとめてコピーしてください。

```sh
docker compose stop cp-lt
mkdir ./cp-lt-backup
docker compose cp cp-lt:/data/. ./cp-lt-backup/
docker compose start cp-lt
```

以前のバージョンへ戻す場合は、コンテナを停止した状態で `compose.yaml`（または `docker run`）のイメージタグを以前のバージョンに戻してください。DBも戻す場合は、復元先の既存の `cp-lt.sqlite-wal` と `cp-lt.sqlite-shm` を取り除き、バックアップの `cp-lt.sqlite` と、存在する場合は同じバックアップの `cp-lt.sqlite-wal` を元の名前で同じディレクトリに復元してから起動してください。

[Dockerによる本番導入手順](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/5pys55wq55kw5akd44g444gu5bco5ywl-DvQbW62lzu)

### Komodoによる運用

Komodoなどのコンテナ管理基盤では、Docker Composeを使わずにGHCRのPublicイメージを直接デプロイできます。

- **イメージ**: `ghcr.io/otusoa/web-comment-viewer:<バージョン>`（認証不要、バージョン固定推奨）
- **永続化**: `/data` へ名前付きVolumeまたはホストディレクトリをマウント
- **環境変数**: `.env.example` を参考に、Komodo側で `BETTER_AUTH_URL`・`BETTER_AUTH_SECRET`・`VENUE_ENCRYPTION_KEY`・`ADMIN_USERNAME`・`ADMIN_PASSWORD` 等を管理
- **稼働確認**: `/api/health` へのHTTPヘルスチェックを設定
- **リバースプロキシ**: WebSocketのUpgradeヘッダーを転送するよう設定

### Railwayによる運用

Railwayでは、リポジトリの`Dockerfile`を使用してデプロイできます。

- GitHubリポジトリをサービスに接続する
- 永続Volumeを作成し、`/data`にマウントする
- 必要な環境変数を設定する
- 公開ドメインを設定する
- Healthcheckを`/api/health`に設定する
- レプリカ数を1にする

SQLiteを使用するため、外部のデータベースサービスは不要です。

[Railwayを含む本番導入手順](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/5pys55wq55kw5akd44g444gu5bco5ywl-DvQbW62lzu)

### Cloudflareとの併用

Cloudflareのプロキシを経由して運用する場合は、HTTPSの適切な設定とWebSocketの転送を確認してください。

CP-LTでは、Cloudflareとの共有秘密値を使用することで、`CF-Connecting-IP`を接続元IPの判定に利用できます。

その場合は、サーバー側の`CLOUDFLARE_ORIGIN_SECRET`とCloudflareの`X-Origin-Secret`ヘッダーを対応させます。

この設定は接続元IP判定のための仕組みであり、オリジンへの直接アクセスを遮断するものではありません。必要に応じてファイアウォール等を別途設定してください。

詳しくは[本番環境への導入](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/5pys55wq55kw5akd44g444gu5bco5ywl-DvQbW62lzu)を参照してください。

### 1000人乗っても大丈夫！danbenchによる負荷試験により、安定した軽量品質確保

大規模なイベントにも対応できる軽量設計
だんまくんは、イベントでの一斉コメント投稿を想定した通信設計を採用しています。

独自の負荷試験ツール「danbench」を使用したLinux環境での検証では、1,000人の同時接続下で15,000件のコメント投稿を処理し、投稿・配信成功率100%を達成しました。

コメントの配信先を登壇者に限定することで、従来の全参加者配信方式と比較して、1,000人規模でのコメント送信回数を約99.9%削減しています。

外部データベースやRedisを必要とせず、単一のDockerコンテナで運用できます。

※ 記載の性能はローカル負荷試験による実測値です。実際の性能はサーバー環境やネットワーク状況によって異なります。

## セキュリティ

### 認証・認可

CP-LTでは、管理者と一般利用者で認証方式を分けています。

| 対象 | 認証方式 |
| --- | --- |
| 管理者・運営者 | ユーザー名・パスワード |
| 共同ホスト | 共通の専用PIN（半角英数字12文字、大文字・小文字を区別しない） |
| 登壇者 | 匿名入場・任意のPIN認証 |
| 参加者 | 匿名入場・任意のPIN認証 |

管理者・運営者の認証にはBetter Authを使用しています。運営者管理は `POST /api/admin/operators`、本人の設定は `POST /api/admin/account`、招待・再設定の確認と実行は `POST /api/operator/link` を使用します。

ログイン画面は `POST /api/operator/prepare` で管理者と共同ホストに共通の署名付きCookie（有効期間30分）を取得します。発行時にはサーバーに受付票を保存しません。同じWi-Fiからの利用を考慮し、発行枚数をIP単位では制限しません。

サーバーは認証中と使用済みの受付票のIDだけをメモリに保持します。同じ受付票で認証中の別のリクエストは409で拒否します。認証失敗時は再試行でき、成功時は元の期限まで再利用を拒否します。未取得・署名不正・使用済み・期限切れ・サーバー再起動後は428が返るため、再度ログインの準備が必要です。署名鍵は起動時に自動生成し、新しい環境変数は不要です。発行済みの運営者セッションの期限には影響しません。

入場用PINは開催ごとに生成される6桁の数字で、登壇者と参加者に共通です。

PIN認証の無効化も可能ですが、公開イベントでは参加対象者や運用方針に合わせて適切な入場制限を検討してください。

### 投稿制限

- コメントは最大25文字
- 空白のみの投稿は禁止
- 原則としてIPと入場セッションの組み合わせごとに1秒に1件まで
- 入場用PINはIPとブラウザの組み合わせごとに5回失敗すると5分間制限
- 共同ホスト用PINはブラウザごとに5回、同じIP全体で50回の失敗を上限とします。上限に達したブラウザまたはIPでは、正しいPINでも5分間ログインできません。成功するとそのIPとブラウザの失敗回数をリセットします。

これらの制限は、不正利用や過剰な投稿を軽減するためのものです。

### Cloudflare Turnstile

Cloudflare Turnstileを任意で有効化できます。

```dotenv
TURNSTILE_ENABLED=true
TURNSTILE_SITE_KEY=
TURNSTILE_SECRET_KEY=
```

本番環境では、実際のホスト名に対応したサイトキーと秘密鍵を使用してください。

開発サーバーではCloudflare公式のテストキーを使用できますが、Dockerなどの本番ビルドではテストキーを利用できません。

[Cloudflare Turnstileの公式ドキュメント](https://developers.cloudflare.com/turnstile/)

## データの取り扱い

CP-LTでは、データの性質に応じてSQLiteとサーバーメモリを使い分けています。

| データ | 保存先 | 主な扱い |
| --- | --- | --- |
| 開催設定 | SQLite | 再起動後も保持 |
| 管理者・運営者認証情報 | SQLite | アカウント削除まで |
| 招待・再設定URLのトークンハッシュ | SQLite | 使用・失効・期限切れから7日後の清掃で削除 |
| 入場セッション | SQLite | 有効期間内に保持 |
| 暗号化済み入場用PIN | SQLite | 開催中の認証に使用 |
| 暗号化済み共同ホスト用PIN・セッションのハッシュ | SQLite | 再起動後も元の有効期限まで利用可能 |
| コメント本文 | メモリ | 最新100件まで保持 |
| WebSocket接続 | メモリ | 再起動時に失われる |
| 登壇枠 | メモリ | 再起動時に失われる |
| 画面収録映像 | 登壇者のブラウザ内 | CP-LTサーバーには保存しない |

コメント本文はSQLiteに保存されず、開催終了時またはサーバー再起動時に消去されます。

CP-LTには、過去の開催のコメントを復元・エクスポートする機能はありません。

ただし、外部の会議アプリなどでプレイヤーの映像を録画した場合、画面に表示されたコメントが録画に含まれることがあります。

### 単一インスタンスでの運用

> ここらへんは要改善します。

コメント履歴、登壇枠、接続情報などはサーバーメモリに保持されています。

SQLiteを共有しても、複数のアプリケーションインスタンス間でこれらの状態は同期されません。

そのため、**本番環境では必ず単一インスタンスで運用してください。**

サーバー再起動時にはメモリ上の情報が失われるため、開催中のデプロイや再起動は避けることを推奨します。

バックアップ・アップデートについては、[運用・アップデートガイド](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/6ygl55so44o744ki44od44ox44oh44o844oi-YB6VYwdlnP)を参照してください。

## 開発環境

CP-LTはpnpm Workspaceを使用したモノレポ構成です。

### 技術スタック

| 分野 | 技術 |
| --- | --- |
| フロントエンド | Vue 3、Vite、Vue Router (SPA) |
| 言語 | TypeScript |
| UI・スタイル | XP.css、SCSS |
| バックエンド | Nitro v3、H3 v2 |
| リアルタイム通信 | CrossWS |
| 認証 | Better Auth |
| ORM | Drizzle ORM |
| データベース | SQLite |
| テスト | Vitest |
| 実行環境 | Node.js 24 |
| パッケージ管理 | pnpm v12 |

### ディレクトリ構成

```text
web-comment-viewer/
├── apps/
│   ├── web/             # Vueフロントエンド
│   └── server/          # Nitroサーバー
├── packages/
│   └── shared/          # 共通型など
├── tests/               # テスト
├── tools/otel/          # Collector設定、検証ツール、運用記録
├── Dockerfile
├── compose.yaml
├── .env.example
├── package.json
└── pnpm-workspace.yaml
```

### 開発サーバーの起動

Node.js 24系とpnpmを用意してください。

`.env.example`を`.env`としてコピーし、以下のように設定します。

```dotenv
BETTER_AUTH_URL=http://localhost:5173

ADMIN_USERNAME=admin
ADMIN_PASSWORD=

BETTER_AUTH_SECRET=
VENUE_ENCRYPTION_KEY=

DATABASE_URL=file:./data/cp-lt.sqlite

TURNSTILE_ENABLED=false
```

管理者パスワードと秘密鍵を設定したうえで、次のコマンドを実行します。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

フロントエンドは次のURLで起動します。

**http://localhost:5173/**

開発時は、ViteからNitroへAPIとWebSocketのリクエストが転送されます。

### 主なコマンド

| コマンド | 内容 |
| --- | --- |
| `pnpm dev` | 開発サーバーを起動 |
| `pnpm build` | 本番ビルド |
| `pnpm typecheck` | 型チェック |
| `pnpm test` | ビルドとテストを実行 |
| `pnpm web:dev` | Web側を個別に起動 |
| `pnpm server:dev` | Nitro側を個別に起動 |
| `pnpm db:generate` | DBマイグレーションを生成 |
| `pnpm db:migrate` | DBマイグレーションを適用 |
| `pnpm db:studio` | Drizzle Studioを起動 |

**通常の更新では、更新後のサーバーを起動するだけで未適用のDBマイグレーションと管理者設定の同期が自動で実行されます。** 開発環境でもDockerでも、事前に `pnpm db:migrate` を実行する必要はありません。

サーバーの起動とは別にDBだけを移行したい場合は、サーバーを停止して `pnpm db:migrate` を使用してください。起動時と同じ処理で、SQLiteの親テーブル再作成に伴う連鎖削除を防ぎ、移行後に外部キーを検査します。`drizzle-kit migrate` の直接実行や `push` との併用は避けてください。

旧運営者ブランチの `0003_parallel_blacklash` が適用済みの環境では、`0004_operators` が入場の認証元の列名とアカウント制約を更新します。適用済みの履歴を書き換える必要はありません。

運営者対応の初回移行（0003）では、認証元が不明な既存の入場セッションがすべて失効します。開催設定・入場PIN・管理者と共同ホストの認証は維持されます。開催中の更新は避けてください。管理者のユーザー名が運営者と重複すると起動できません。

開発に関する詳細は[開発者向けガイド](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/6zal55m66icf5zcr44gr44ks44kk44oj77yi5bel5lql5lit77yj-0DL0odNfB0)を参照してください。

### 品質チェック（GitHub Actions）

[Quality](.github/workflows/quality.yml) と [Danbench](.github/workflows/danbench.yml) は PR、マージキュー、main への push で独立して実行されます。同じ PR に新しいコミットが届くと各ワークフローの古い実行をキャンセルします。

| チェック名 | 検査内容 |
| --- | --- |
| Workflow lint | actionlint でワークフロー、ShellCheck で CI スクリプトを検査 |
| Linux quality | ロックファイル固定の本番ビルド、アプリとテストの型検査、Vitest、本番コンテナの起動とヘルスチェック |
| Linux benchmark | danbench 専用の型検査、負荷試験、レポート保存 |

danbench は外部ネットワークを遮断した Linux コンテナで、少人数の投稿、投稿制限、再接続、100人一斉投稿を検証します。
通信失敗や配信漏れ、参加者への誤配信などがあると失敗します。共有ランナーの負荷によるばらつきを考慮し、遅延や CPU 使用率には合否の基準を設けていません。
Actions → Danbench → 対象の実行 → Summary で、試験ごとの合否・投稿数・配信数・登壇者への配信遅延・CPU・メモリと失敗理由を確認できます。
グラフ付き HTML と JSON は Summary のダウンロードリンクから取得し、ZIP を展開して HTML を開いてください。生成済みのファイルは試験失敗時も Artifacts に14日間保存します。
1,000人の一斉投稿を30秒間追加するには、Actions → Danbench → Run workflow で `burst` を有効にします。

Linux と Docker での再現手順です。リポジトリのルートで実行します。

```bash
docker build --target build -t cp-lt:ci-build .
bash .github/scripts/check.sh typecheck
bash .github/scripts/check.sh test
bash .github/scripts/check.sh runtime
```

負荷試験だけを実行する場合は次の手順を使います。

```bash
bash .github/scripts/danbench.sh typecheck
docker build --target danbench -t danbench:ci .
bash .github/scripts/danbench.sh bench
```

Release Please は独立して動作します。GitHub の Rulesets で各チェックを個別にマージ条件に指定できます。

### サーバー負荷試験（danbench）

Node.js 24 と [Grafana k6](https://github.com/grafana/k6/releases/tag/v2.4.0) を用意し、`pnpm build` 後に `pnpm danbench server` で簡易試験を実行できます。
100人の一斉投稿は `pnpm danbench server burst --users 100 --duration 60s` で測定します。
ローカル専用のサーバーと一時DBを使用し、配信結果・遅延・CPU・メモリを HTML と JSON に保存します。
Windows と Linux で接続受付の挙動が異なるため、本番に近い比較には [Linux コンテナでの試験](tools/danbench/README.md#linux-コンテナでの試験)を使用できます。
[シナリオと判定基準](tools/danbench/README.md)を参照してください。

Node.js 本番サーバーでは、一斉投稿時の接続待ち行列の長さを 2,048 に指定し、HTTP Keep-Alive のアイドル時間を30秒に設定しています。
実際に待機できる接続数は OS の上限にも依存します。接続待ち行列が埋まると、接続拒否や再送による遅延が発生する場合があります。
Keep-Alive で次の投稿時に既存の接続を再利用できますが、待機中もソケットを使用します。

### 可観測性（OpenTelemetry）

ローカルDocker Composeでは `otel` プロファイルでCollectorを追加できます。ソースからの起動、Secretの設定、Grafanaでの到達確認、WALの復旧手順は [Observabilityガイド](tools/otel/README.md) を参照してください。

管理者・運営者のログイン／ログアウト、運営者の招待・登録・停止・復帰・削除、再設定URLの発行・取消・利用、アカウント変更、セッション失効と他ユーザーのセッション参照を監査ログへ記録します。成功はINFO、既知の競合・資格情報拒否はDEBUG、認可拒否はWARN、内部障害はERRORです。DEBUGを含める場合は `LOG_LEVEL=debug` を指定します。ログはstdoutと有効時のOTLPで同じ許可属性へ投影し、パスワード・PIN・URL・トークン・Cookie・セッションID・表示内容は含めません。通常の自己セッション一覧とリンクの有効性確認は記録しません。拒否集約と認証ログの保証範囲は [引き継ぎ](tools/otel/docs/observability-handoff.md) を参照してください。

管理者・運営者は管理画面の「アカウント」で自分のユーザーIDを確認・コピーし、監査ログの `actorId` と照合できます。管理者のIDは `admin` で、運営者のIDはUUIDです。
管理者は「運営者」の一覧で各運営者のUUIDを確認・コピーできます。検索欄にUUIDの全文を貼り付けると、該当する運営者を検索できます。

HTTPリクエストではサーバー生成UUIDを `event.context.requestId` に一度だけ設定し、許可された監査イベントで共有します。クライアント提供のヘッダー・本文のIDは採用しません。起動・終了・定期処理・拒否集約には付けません。H3との対応を持たないBetter Auth内部LoggerとログインHookにも付けず、WebSocket監査への伝播は後続工程とします。

## 既知の制約

### 画面収録

ブラウザの画面収録API（`getDisplayMedia`）を使用するため、ブラウザやOSの制約を受けます。

macOSの通常ブラウザでは、共有する画面やウィンドウ、描画状態によって、収録した映像が停止する場合があります。PWAとして起動することで回避できる場合がありますが、解消を保証するものではありません。

CP-LTでは、以下の機能を用意しています。

- 画面収録の動作確認
- 収録映像の状態確認
- 画面の再共有
- 小窓による表示補助
- 画質や共有対象の設定

発表前に実際の端末とブラウザで動作確認することを推奨します。

トップの「登壇の練習・画面収録の動作確認」から `/capture-test` を開くと、開催前でも登壇枠を使わずに練習できます。ページの読み込み後、練習に入室API・Turnstile・コメント用WebSocketは使いません。

1. 本番と共通の登壇準備ガイドでオンラインか会場を選び、発表資料を選択します。小窓に対応した環境では、小窓の案内も表示します。
2. 「流す」で入力したコメント（空欄ならサンプル）を表示します。「3秒ごとに流す」で資料を操作しながらサンプルを確認できます。コメントはブラウザ内だけで処理し、本番には投稿しません。会議アプリで画面を共有すると練習の映像も映ります。
3. 「準備完了」で自動最小化の設定を適用します。自動再生を止めるには操作パネルを元に戻して「自動再生を停止」を押します。「診断結果」を開くと収録状態の確認・コピーができます。

案内をスキップした場合も、操作パネルの「登壇準備ガイド」で開き直せます。

これらの機能は、すべての環境で画面収録の継続を保証するものではありません。

### 複数登壇者

同時に使用できる登壇枠は1つです。

複数の登壇者が同時にプレイヤーを利用することはできません。

前の登壇者が退出してから、次の登壇者が入室してください。

### 配信機能

CP-LT自体は発表映像や音声を配信しません。

オンラインイベントではZoomなどの会議アプリを併用してください。

## ドキュメント

利用方法や環境構築、運用に関する詳細はOutline Wikiにまとめています。

### 利用者向け

- [利用ガイド](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/5yip55so44ks44kk44oj-m1p3xTZuHc)
- [はじめに](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/44gv44gy44kb44gr-FBRVcYh29m)
- [参加者向け](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/5yc5yqg6icf5zcr44gr-aTDvVmSOam)
- [登壇者向け](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/55m75aoh6icf5zcr44gr-j9Oxigy35F)
- [管理者向け](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/566h55cg6icf5zcr44gr-tkZ82X3jEw)
- [よくある質問](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/44ki44gp44gc44kl6loq5zwp-gtzh3aWkSL)

### 導入・運用

- [導入・運用ガイド](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/5bco5ywl44o76ygl55so44ks44kk44oj-9Q6bdKpc4U)
- [システム要件](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/44k344k544og44og6kab5lu2-tCTivU42xM)
- [クイックスタート](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/44kv44kk44od44kv44k544k44o844oi-XaqRhNHMQ3)
- [本番環境への導入](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/5pys55wq55kw5akd44g444gu5bco5ywl-DvQbW62lzu)
- [環境変数・設定](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/huan-jing-bian-shu-she-ding-YOr0P8c8HB)
- [運用・アップデート](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/6ygl55so44o744ki44od44ox44oh44o844oi-YB6VYwdlnP)

### 開発者向け

- [開発者向けガイド](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/6zal55m66icf5zcr44gr44ks44kk44oj77yi5bel5lql5lit77yj-0DL0odNfB0)
- [アーキテクチャ](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/44ki44o844kt44og44kv44ob44oj-Kx6yhOAO05)
- [開発環境](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/kai-fa-huan-jing-Vw1ELwf44j)
- [コントリビューション](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/44kz44oz44oi44oq44ot44ol44o844k344on44oz-9nztDc5tb6)

## コントリビューション

バグ報告や改善提案、Pull Requestを歓迎します。

不具合を報告する場合は、使用環境、再現手順、期待する動作と実際の動作を記載してください。

画面収録に関する問題では、アプリ内の「画面収録の動作確認」から取得した診断結果も参考になります。

報告には管理者パスワード、入場用PIN、共同ホスト用PIN、秘密鍵などの機密情報を含めないでください。

- [Issues](https://github.com/otusoa/web-comment-viewer/issues)
- [Pull Requests](https://github.com/otusoa/web-comment-viewer/pulls)

## 原作・謝辞

本プロジェクトは、[yuito-it/discord-comment-viewer](https://github.com/yuito-it/discord-comment-viewer) に着想を得て開発しています。

Discordへの依存を取り除き、Vue 3とNitroを中心としたWebアプリケーションとして構成しています。

元プロジェクトの開発者および関連するオープンソースソフトウェアの開発者に感謝します。

## 特許・権利関係について

本アプリは、コメント表示・配信に関連する第三者の特許権を考慮し、以下の設計方針を採用しています。

- 動画の配信・保存を行わない
- 画面収録した映像は登壇者のブラウザ内で処理する
- コメントと動画の再生時間を関連付けない
- コメントの垂直方向の表示位置を乱数で決定する
- コメント間の衝突判定、追いつき判定、重複回避のための表示位置制御を行わない

本アプリは、LTや勉強会などにおけるリアルタイムなコミュニケーションを目的としています。

これらの設計方針は、第三者の特許権その他の権利を侵害しないことを保証するものではありません。

詳細は[ライセンス・権利関係](https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/44op44kk44k744oz44k544o75qip5yip6zai5lc-lp08gVqlSM)を参照してください。

## ライセンス

本プロジェクトは[MIT License](LICENSE)で公開しています。

©2026 Eita Kobayashi
