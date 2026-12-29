# Collector分離の設計PoC

## 構成

`CP-LT / Pino → 標準出力 → Docker json-file → Collector filelog → 永続送信キュー → OTLP/HTTP → 受信先`

PoC専用のComposeでアプリ内のOTLP送信を無効化した。Collectorはアプリの起動順やヘルスチェックに関与しない。受信先は別コンテナのローカルOTLPテスト受信器で、受信したデータをデバッグ出力する。

Collectorは対象アプリのログディレクトリだけを読み取り専用でマウントする。Dockerソケットとホストへのポート公開は不要。Linux Docker Engineの `json-file` とログディレクトリへのアクセスが前提。アプリコンテナを再作成するとログパスが変わるため、Collectorのマウントを再設定する必要がある。Dockerのログディレクトリを読み取れる権限も運用上の検討事項となる。

転送形式はDockerの記録時刻、Pinoレベルに対応するOTel severity、`service.name=cp-lt`、本文に格納した `event` に絞った。Pinoの `msg` や任意属性は転送しない。これはPoCのデータ最小化方針であり、採用時に検索や障害調査で必要な項目を決める。

Docker側は10 MB×3ファイル。Collectorの読み取り位置と最大10,000ログレコードの送信キューは名前付きボリュームに永続化する。送信先障害では再試行し、キューに追加できない間はファイル読み取り側でも再試行する。この構成でも未読ファイルのローテーション削除、ディスク障害、受信成功応答の消失などによる欠落・重複の可能性がある。送信順序も保証しない。[OpenTelemetry Collectorの耐障害性](https://opentelemetry.io/docs/collector/resiliency/)

## Worker方式との比較

2026-12-29にDocker Engine 29.10.2のLinuxコンテナで検証。アプリは `7eff2e4` のDockerfileからビルドしたイメージを両方式に使用。Collectorはイメージタグ `0.140.0` で、起動ログのバージョン表示は `0.140.1` だった。

| 観点 | 現行Worker方式 | Collector分離 |
|---|---|---|
| アプリ起動 | SDKとExporterの初期化をアプリ側で実施 | Collectorなしで起動し、`/api/health` はHTTP 200 |
| 終了 | 1秒の送信予算。Dockerの合格閾値1,500 ms。既存実測の最大1,070 ms。今回の同一イメージで既存7ケースが再度通過 | Collector停止中にSIGTERMを送り、終了コード0。ホストでの送信コマンド開始直前からDockerの `FinishedAt` まで約180 ms（1回、Worker試験と計測起点が異なる） |
| 終了ログ | `nitro.close` は標準出力に記録 | Collector停止中の `nitro.close` とアプリ再起動時の `nitro.start` を、Collector復帰後に受信 |
| 下流障害 | 期限で通信と再試行を打ち切る。送信待ちを永続化しない | 受信先停止中もアプリのヘルスは200。送信再試行の発生後にCollectorをSIGKILL。再起動で永続キューから3件を復元し、受信先に `nitro.close`、`nitro.start`、`venue.restored` が到着 |
| 再読込 | 標準出力の再読込は方式の対象外 | 読み取り位置を復元。平常時のCollector再起動でも観測対象の起動3件・終了2件は増えなかった |
| 転送内容 | [既存PoCの確認項目](review-results.md)を参照 | 実ログの時刻・Info・イベント名を受信。模擬Warnの本文とネストした秘密マーカーは受信先に出ず、不正JSONに含めた別のマーカーも静かな破棄の設定後にCollector・受信先のログに出なかった |

永続キューの復元では、強制停止時に送信処理中だった項目1件をキューに戻したこともCollectorログで確認した。受信順はこの試験で起動ログが終了ログより先になるケースがあった。

既存の終了要件・観測項目は [shutdown-results.md](shutdown-results.md) に残している。今回確認したのはローカルでの構成成立と少数ログの復旧。Danbenchによる同条件での負荷比較、CPU・メモリ・ディスク、ローテーションとアプリ再作成、キュー満杯・ディスク枯渇、HTTP 503・無応答・認証失敗の分離構成での再試験、外部基盤での認証・TLS・検索は未検証。特に対象コンテナ再作成時の追従方法とDockerログを読む権限の設計は、本体統合を判断するために残る。

## 再現手順

リポジトリ直下で実行する。テスト用アプリは外部ポートを公開しない。Composeの認証値は隔離されたローカル試験用。

```powershell
docker build -t cplt:collector-poc .
$pocCompose = @('-p', 'cplt-collector-split-poc', '-f', 'tools/otel-poc/collector-separated.compose.yaml')
docker compose @pocCompose up -d cp-lt
docker compose @pocCompose exec -T cp-lt node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>console.log(r.status))"
$pocApp = docker compose @pocCompose ps -q cp-lt
$env:POC_LOG_DIR = (docker inspect --format '{{.LogPath}}' $pocApp) -replace '/[^/]+$',''
docker compose @pocCompose run --rm --no-deps collector validate --config=/etc/otelcol/collector.yaml
docker compose @pocCompose up -d collector backend
docker compose @pocCompose logs backend
```

ヘルス確認はアプリ起動後に実行する。Collector追加時はアプリの再作成を避けるためサービスを指定する。再作成した場合は `POC_LOG_DIR` を取り直し、Collectorを再作成する。

1. 受信器に `nitro.start` が出たことを確認してから、`docker compose @pocCompose stop backend` で停止する。
2. アプリがHTTP 200を返すことを確認し、`docker kill --signal TERM $pocApp` と `docker compose @pocCompose start cp-lt` で同じコンテナを再起動する。
3. Collectorのログに再試行が現れたら、`docker compose @pocCompose kill -s SIGKILL collector` で強制停止する。停止中もアプリのヘルスを確認できる。
4. `docker compose @pocCompose start backend collector` で復帰させ、Collectorログのキュー復元と受信器の `nitro.close`、`nitro.start` を確認する。
5. Collectorだけを停止し、手順2と同様にアプリを再起動する。Collectorを復帰させ、停止中のログが到着することを確認する。
6. 終了時は `docker compose @pocCompose --profile collector --profile backend down -v` でこのPoCのコンテナと試験データを削除する。

Worker比較試験は `$env:POC_IMAGE='cplt:collector-poc'` を設定し、`node --test --test-reporter=dot tools/otel-poc/docker-shutdown.mts` で実行した。
