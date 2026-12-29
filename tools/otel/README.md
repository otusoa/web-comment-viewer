# Observability

ローカルDocker Composeを運用の基準とする。標準出力のPinoログは常時利用でき、`otel` プロファイルとアプリのOTLP設定を有効にすると、Collector経由でGrafana CloudまたはセルフホストのLokiへ送信できる。

## ローカル起動

リポジトリルートで作業する。[アプリの導入手順](../../README.md#2-環境変数を設定する) と [設定例](../../.env.example) を参考に `.env` を用意する。ローカルでの確認では `BETTER_AUTH_URL=http://localhost:8080`、`CP_LT_PORT=127.0.0.1:8080` を使用できる。

Collectorを使わない場合はOTLPの設定を無効にして次を実行する。`/api/health` が200になり、`docker compose -f compose.yaml logs cp-lt` に起動ログが出ることを確認する。

```sh
docker compose -f compose.yaml up -d --wait
```

### Collectorを使う場合

1. `.env` の `GRAFANA_OTLP_USERNAME` に送信先のBasic認証ユーザー名、`GRAFANA_OTLP_ENDPOINT` にOTLPベースURLを設定する。Grafana Cloudでは、検証用StackのOpenTelemetryカードに表示される数字のInstance IDとHTTPSのゲートウェイURLを使う。セルフホストではLokiへの取り込みを受け付けるBasic認証付きゲートウェイのユーザー名とURLを使う。ベースURLの末尾は通常 `/otlp` で、Collectorがその後ろに `/v1/logs` を付ける。
2. `.env` の `GRAFANA_OTLP_PASSWORD` にGrafana Cloudの `logs:write` トークン、またはセルフホスト側のBasic認証パスワードを設定する。`$` などを含む値は単一引用符で囲む。Composeがこの値をCollector専用のSecretとして渡す。アプリ送信用ユーザーのbcrypt形式htpasswdは `.secret-otlp-htpasswd` に保存する。対話入力で生成する場合は `docker run --rm -it httpd:2-alpine htpasswd -nBC 10 cplt-app` を使用できる。htpasswdの別の配置先は `CPLT_OTLP_HTPASSWD_FILE` で指定する。ホスト上でアクセスを制限し、コンテナ内でUID 10001から読めるようにする。
3. `.env` に `OTEL_LOGS_EXPORTER=otlp`、`OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=http://otel-collector:4318/v1/logs`、`OTEL_EXPORTER_OTLP_LOGS_HEADERS=authorization=Basic%20<URLエンコードしたBase64値>` を設定する。Base64の元はhtpasswd作成時と同じ `ユーザー名:パスワード`。この資格情報はCollectorの受信専用なので、Grafanaトークンとは別に生成する。
4. ソースから検証する場合は、`.env` で `CP_LT_IMAGE_TAG=local-observability` を指定して次を実行する。公開イメージを使う場合はOTLP送信対応のタグを指定し、最初に `docker compose -f compose.yaml pull cp-lt` を実行する。その後 `up` から `--build` を外すとCollectorだけを必要時にビルドできる。

```sh
docker compose -f compose.yaml --profile otel up -d --build --wait
docker compose -f compose.yaml --profile otel ps
```

Collectorは [Dockerfile](Dockerfile) で [設定YAML](collector-phase1d.yaml) をイメージに含め、公式バイナリをUID/GID 10001で直接実行する。単体イメージは `docker build -t cplt-collector:local tools/otel` で作成できる。起動時に必要なのは同じ環境変数、Secretファイルの読み取り専用マウント、`/var/lib/otelcol` への名前付きVolume。ComposeではCollectorへのOTLP・ヘルス・メトリクス用のポートは内部ネットワークで利用する。

### Grafanaでの到達確認

`.env` の `OTEL_SERVICE_VERSION` に検証回を識別できる値（例 `local-compose-01`）を設定し、`docker compose -f compose.yaml --profile otel up -d --force-recreate cp-lt` で起動ログを発生させる。Grafana Exploreで送信先のLokiデータソースと、再作成した時刻を含む範囲を選択する。次のクエリで該当する `nitro.start` が見つかれば到達確認となる。

```logql
{service_name="cp-lt"} | service_version="local-compose-01" | event="nitro.start"
```

Composeの起動成功やアプリの `exporterSucceeded` は途中経路の確認に使う。実環境への到達結果はExploreで確認した時刻・検証用のバージョン値とともに記録する。
[GrafanaのOTLPログ取り込みと属性マッピング](https://grafana.com/docs/loki/latest/send-data/otel/)

### WALと障害復旧

- 初回起動時にDockerがイメージ内の `wal/` を空の名前付きVolumeへコピーする。以前のComposeで初期化済みのVolumeは、同じComposeプロジェクト名で再利用できる。既存の非空Volumeに正しい `wal/` がない場合は、既存データを保ったまま所有者 `10001:10001` とモード `0700` を確認する。
- 下流の一時障害ではCollectorが再試行する。同じComposeネットワークから `http://otel-collector:13133/health` と `http://otel-collector:8888/metrics` を確認する。下流の復旧後は `otelcol_exporter_queue_size` の減少、`otelcol_exporter_sent_log_records` の増加、下流への到達を確認する。
- Collectorの再起動は `docker compose -f compose.yaml --profile otel restart otel-collector`。設定やSecretファイルの差し替え後は `up -d --force-recreate otel-collector` を使う。通常の `down` ではSQLiteとWALのVolumeを保持する。復旧時は同じプロジェクト名を使い、`down -v` は避ける。
- Collectorのみ停止するには `docker compose -f compose.yaml --profile otel stop otel-collector` を使う。アプリは標準出力とHTTP・WebSocketの処理を継続する。長時間OTLPを止める場合は、アプリ側のOTLP設定も無効にしてアプリを再作成する。

## 検証と過去の記録

Phase 4-D第1段階では、共通ロガーへイベント別Allowlistと60秒の拒否集約（通常64分類＋Overflow固定6枠）を実装した。後続の依頼で運営者管理・アカウント／セッション操作と共通認証の記録地点、HTTPのrequestId伝播を実装した。成功はINFO、既知の競合・認証拒否はDEBUG、認可拒否はWARN、内部障害はERROR。DEBUGを見る場合はアプリに `LOG_LEVEL=debug` を設定する。集約件数はプロセスメモリのみで管理し、終了・再起動時に失われ得る。requestIdはサーバー生成UUIDをHTTPの許可イベントで共有し、起動・終了・定期処理・集約には付けない。WebSocket監査は後続工程。[引き継ぎのHTTP実装範囲](docs/observability-handoff.md#http-requestid伝播2026-12-30) を参照。

- [validation/](validation/) に過去のPoCで使用した模擬下流・合成ログ生成器と、CI用Workerフィクスチャーを置く。Grafanaへの到達確認は製品Composeで行う。
- [Compose検証記録](docs/phase3e-compose-results.md) と [Collector運用・認証の詳細](docs/collector-phase1d.md) に結果と手順を記録する。
- [引き継ぎ](docs/observability-handoff.md) に残作業を記録する。[Railway適用計画](docs/phase3e-railway-plan.md) と専用Dockerfile・起動スクリプトは過去のPoC資産として保持する。
- 初期PoCの構成と検証記録は [再編前のGit履歴](https://github.com/otusoa/web-comment-viewer/tree/005020f1815f9319e83ef13173075b375aa6f592/tools) を参照。
