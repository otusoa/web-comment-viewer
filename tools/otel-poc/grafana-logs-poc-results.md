# Grafana Cloud Logs 先行接続 PoC（Collector 単体）

この文書は初回試験時点の記録。後続のPhase 1-AでRailway WAL復旧を確認済み。Grafana Exploreでの利用者確認とPhase 3-Cのアプリ由来合成ログの記録は [Observability開発の引き継ぎ](observability-handoff.md) を参照する。

2026-12-29、ブランチ `issue/poc-65`、作業開始時 HEAD `fee7499d9b52ca15e59b4224c10713225345f1a9`（作業ツリーはクリーンだった）。

**状態: 承認を得て Railway `mac-stage` のステージング patch `6693473f` を適用済み（07:11 UTC）。`otel-wal-collector-poc` は通常の Grafana Cloud 向け設定で Online（Volume `/var/lib/otelcol` マウント済み）。本番 `production` と `web-comment-viewer` の設定変更はなし。補助テストサービスは試験後に削除済み。秘密情報の実値は取得・表示・変更・再作成・コミットしていない。正常認証による Grafana Cloud への送信は Export エラーなし（最終的な Explore 画面確認は利用者側で必要）。Railway Volume 上の WAL 復旧試験は投入不成立により未完了。**

## 1. 実装ファイル

- [grafana-logs-poc.yaml](grafana-logs-poc.yaml): Collector Contrib `0.167.0` 向けのログ専用設定。
- [grafana-logs-gen.mjs](grafana-logs-gen.mjs): テスト用の合成ログ生成器（OTLP/HTTP JSON mapping で `/v1/logs` へ POST）。INFO・WARN・ERROR の `severityText` / `severityNumber`（9 / 13 / 17）、`timeUnixNano`、本文、`eventName` と `event` 属性、`poc.run_id`、Resource Attributes（`service.name=cp-lt-grafana-poc`、`service.version`、`deployment.environment.name`）を含む。個人情報・秘密情報は含めない。
- [grafana-logs-local-test.mjs](grafana-logs-local-test.mjs): ローカル Docker の検証スクリプト（模擬受信器・不正認証・WAL 復旧・キュー溢れ）。実行後にコンテナ・ボリューム・ネットワークを自動削除する。

既存の `collector-portable.yaml`・Compose ファイル・`apps/server` のロギング実装・Pino 定義・SDK・Worker・有限キュー・Nitro 終了処理は変更していない。既存 PoC からは `file_storage`（`fsync: true`）、`health_check`（`[::]` 待受、`/health`）、`memory_limiter`、`sending_queue` に `storage: file_storage` と `block_on_overflow: false` を組み合わせる設計を再利用し、Railway の `--config=env:POC_COLLECTOR_CONFIG` による設定注入と `RAILWAY_RUN_UID=0` の実行方法は前回の WAL 検証で動作確認済みのものを再利用した（filter / transform による `cp-lt` 選別は、合成ログの属性・Severity・Event をそのまま観測するため今回は入れていない）。

## 2. Collector の構成と 0.167.0 の整合

対象イメージ `otel/opentelemetry-collector-contrib:0.167.0` で `components` と公式 README（v0.167.0 タグ）を確認し、正規名を使っている。

| 種別 | 設定名 | 備考 |
|---|---|---|
| 受信 | `otlp`（HTTP `[::]:4318`） | 内部ネットワークからのみ想定（公開ドメイン不要） |
| 加工 | `memory_limiter`（limit 192 MiB / spike 48 MiB） | 最小構成。`batch` プロセッサは **v0.167.0 で廃止予定（deprecated）警告が出る**ため使わない |
| 送信 | `otlp_http/grafana_cloud` | 正規名は `otlp_http`（`otlphttp` は非推奨の別名） |
| 認証拡張 | `basic_auth/grafana_cloud` | 正規名は `basic_auth`（`basicauth` は非推奨の別名）。`client_auth` で Basic ヘッダーを生成 |
| 永続化拡張 | `file_storage` | `directory: /var/lib/otelcol`、`create_directory: true`（存在しないと `validate` が失敗するため明示）、`fsync: true` |
| ヘルス拡張 | `health_check` | `[::]:${env:PORT:-13133}`、`/health` |

`extensions` と `otlp_http` の参照関係、環境変数展開、`file_storage` のディレクトリ条件は `otelcol-contrib validate`（ファイル指定と `--config=env:POC_COLLECTOR_CONFIG` の両方）で exit 0 を確認済み。起動ログに deprecated 警告は出ていない。

### Grafana Cloud への接続と認証

公式ドキュメント [Send data to the Grafana Cloud OTLP endpoint](https://grafana.com/docs/grafana-cloud/send-data/otlp/send-data-otlp/) と [Set up OpenTelemetry Collector](https://grafana.com/docs/grafana-cloud/monitor-applications/application-observability/collector/opentelemetry-collector/) に従う。

- ベースエンドポイント `${env:GRAFANA_CLOUD_OTLP_ENDPOINT}`（`https://otlp-gateway-prod-ap-northeast-0.grafana.net/otlp` 想定）を `otlp_http` の `endpoint` に指定すると、Exporter が Logs 用に **`/v1/logs` を付加**して送信する（実測の 401 応答でも `.../otlp/v1/logs` への到達を確認）。
- 認証は Basic 認証で、ユーザー名 `${env:GRAFANA_CLOUD_INSTANCE_ID}`（Instance ID `1979189`）、パスワード `${env:GRAFANA_CLOUD_API_KEY}`（Secret）。設定ファイルに値を直書きせず、`basic_auth` の `client_auth` に環境変数を渡すため YAML 内に生の認証ヘッダーや Base64 文字列を置かず、パスワードは Collector の機密文字列型として扱われる。`username` / `password` 形式の組み合わせは公式の Collector 向けスニペットと一致する。
- パイプラインは `logs` のみで、Metrics・Traces のパイプラインは定義していない。

### WAL（永続キュー）と容量・グレースフルシャットダウン

- `sending_queue.storage: file_storage` を指定した永続キューは、[exporterhelper README](https://github.com/open-telemetry/opentelemetry-collector/blob/v0.167.0/exporter/exporterhelper/README.md) にある通り **メモリキューを併用せずディスク上に保持する**。
- 容量は `sizer: bytes` で `queue_size: ${env:POC_QUEUE_BYTES:-536870912}`（既定 **512 MiB**）。マウント先の Volume は 1,024 MB（1 GiB）なので、その約半分に収まる上限とし、ファイルシステム上のページ割り当てや一時データの余裕を残す。`block_on_overflow: false` のため上限到達時は送信要求を待たせず拒否・破棄する。
- 実際の保存ファイルは `<directory>/exporter_otlp_http_grafana_cloud_logs`（bbolt 形式）で、Railway Volume のマウント先 `/var/lib/otelcol` 配下に作られる。`max_elapsed_time: 24h`、再試行間隔は初期 1 秒・最大 30 秒。
- `retry_on_failure` は 5xx・通信失敗を再試行し、401 のような恒久認証エラー（non-retryable）はリクエストをドロップしてログへ出す（不正認証試験で実測）。
- グレースフルシャットダウンは Collector 本体が SIGTERM を受けて行い、`file_storage` を含む拡張を停止してキューをディスクへ確定させる。Railway 再デプロイ時は同じ Volume を新コンテナが読み直す。なお公式イメージは `User=10001:10001` だが、root 所有の新規 Volume（0755）に対して 10001 で起動すると `open /var/lib/otelcol/exporter_otlp_http_grafana_cloud_logs: permission denied` で起動失敗することをローカルで確認した。このため Railway 側には `RAILWAY_RUN_UID=0` を設定して UID 0 で実行する構成にしている（前回の WAL 検証でも同じ設定で成功している）。

## 3. Railway のステージング状態（適用前の確認結果）

対象: Project `attractive-prosperity`（`74332abb-3273-4fb4-8f25-fc8b4904b431`）、Environment `mac-stage`（`9c5761c9-540e-4be7-bc45-b4dbe0cc7283`）。プロジェクトには環境が `mac-stage` と `production` の 2 つあることを確認した。

既存のステージング patch `6693473f-255a-49f7-b2dd-35a0f78849e7` を上書きせず、以下を `staged: true`・`skipDeploys: true` で追記した。現在のステージングは **status `STAGED`・changeCount 18** で、変更リソースは次の 2 件だけ（`destructive: false`、ステージング内容を破棄せず実環境へも未適用）。

1. サービス `otel-wal-collector-poc`（id `08eea988-6414-477e-a727-3b77cc5f0fa0`）の新規作成
   - Image: `otel/opentelemetry-collector-contrib:0.167.0`（既にステージング済み）
   - Volume マウント: `/var/lib/otelcol`（既にステージング済み）
   - Start Command: `/otelcol-contrib --config=env:POC_COLLECTOR_CONFIG`（追記）
   - Healthcheck: パス `/health`、タイムアウト 35（追記）
   - Restart Policy: `NEVER`（追記。PoC 中のクラッシュを自動再起動で隠さないため）
   - 追加変数（追記、いずれも非機密）: `PORT=13133`、`GOMEMLIMIT=192MiB`、`RAILWAY_RUN_UID=0`、`POC_COLLECTOR_CONFIG`（`grafana-logs-poc.yaml` と同一内容で `${env:...}` 参照のみを含み秘密値なし）
   - 既存のステージング済み変数（値は未読・未変更・未再作成）: `GRAFANA_CLOUD_API_KEY`（Sealed）、`GRAFANA_CLOUD_INSTANCE_ID`（Sealed）、`GRAFANA_CLOUD_OTLP_ENDPOINT`（Sealed）
2. Volume `otel-wal-collector-poc-data`（id `e6ffe2c4-80eb-4e85-8aee-d1b6621d318f`）の新規作成
   - サイズ 1,024 MB（1 GB）、リージョン `asia-southeast1-eqsg3a`、マウント `/var/lib/otelcol`（いずれも既存のステージングのまま）

`environment-status` 上も保留作業はこの patch のみで、既存サービス `web-comment-viewer`（id `7c17c554-87cc-402f-803d-f7a976de0876`）への変更はステージングにも適用にも含まれていない。公開ドメインや TCP Proxy は作っていない。

## 4. ローカル Docker 検証の結果

再現コマンド: `node tools/otel-poc/grafana-logs-local-test.mjs`（1 回の連続実行で下記の結果を取得。テスト用ダミーキーと誤ったキーのみを使用し、実際の API キーは未使用）。合成ログの受信内容は模擬受信器が保存したリクエスト（Exporter 既定の gzip 圧縮を展開）から確認している。

| 試験 | 条件 | 結果 | 判定 |
|---|---|---|---|
| 構文検証・起動 | `validate`（ファイル／env 設定）と実起動 | 両方式で exit 0。deprecated 警告なし | 合格 |
| A（模擬）基本接続・合成ログ | 模擬受信器へ INFO/WARN/ERROR 12 件 | 生成器 HTTP 200（`partialSuccess:{}`）、受信バッチ 200 で 1 バッチ。展開後のバイト列に `cp-lt-grafana-poc`、`deployment.environment.name`、`poc.grafana.info` / `warn` / `error`、run ID が全て存在（個別の Severity 数値や Timestamp の型・値までは未デコード） | 合格（項目の一部は文字列確認） |
| ヘルスチェック | `/health` を起動後・再作成後に HTTP GET | HTTP 200（`{"status":"Server available",...}`） | 合格 |
| グレースフルシャットダウン | `docker stop -t 20`（SIGTERM） | 停止まで約 480〜1,166 ms、ログに `Shutdown complete` と Health `unavailable` への遷移を確認 | 合格 |
| B（不正認証） | 実 Grafana Cloud OTLP エンドポイントへ誤ったダミーキーで 3 件送信 | 宛先 `.../otlp/v1/logs` が **HTTP 401**（`code = Unauthenticated`）を返し、恒久エラー（non-retryable）として 3 件ドロップ。`basic_auth` のヘッダー生成と疎通は機能 | 合格 |
| B（秘密非露出） | 上記実行中の Collector 全ログを検査 | ダミーキー文字列・`Basic ` ヘッダーの露出ともに 0 件（設定ダンプも出ていない） | 合格 |
| C（WAL 永続化・復旧） | 下流 503 で遮断中にマーカー入り 9 件送信（受付 200）→ 下流 OK 応答 0 件を確認 → WAL ファイル（32,768 B の bbolt ファイル）存在を確認 → 同じ Volume でコンテナを作り直し | 再作成後 `/health` 200・起動ログに `Loaded queue metadata`（`itemsSize: 9`）と未配信分の requeue を確認。遮断解除後、**新規に生成器を実行せず**マーカーを含むバッチが下流へ 200 で到達（`markerBatchesReceivedAfterUnblock: 1`） | 合格（模擬受信器での確認） |
| D（キュー容量上限） | 下流 503 のまま `POC_QUEUE_BYTES=65536`（64 KiB）に縮小して 500 件×6 回を投入 | 送信元への HTTP 応答は全 6 回が **503 `{"code":14,"message":"sending queue is full"}`**。Exporter の自己メトリクス `otelcol_exporter_enqueue_failed_log_records` は 3,000（シリアライズ前後のカウント差異・再試行の内訳までは未分解）。Collector は落ちずヘルスは 200 を維持 | 合格（縮小上限条件でのみ実施） |
| 既定 UID（非 root）の Volume アクセス | `--user 10001:10001` で root 所有 Volume に起動 | `permission denied` で exit 1。`RAILWAY_RUN_UID=0` の必要性を裏付け | 設定で対応済み |

### ローカルでは未実施のもの

- 実際の `GRAFANA_CLOUD_API_KEY` を使った **正常認証（HTTP 200）** と、**Grafana Cloud Loki への実データ投入**（API キーの実値を取得しない条件のためローカルでは未実施）。
- **Grafana Explore での検索確認**（Stack へのログ到達そのものがまだ未実施のため）。
- **1 GiB の実 Volume 満杯時のディスク挙動**（ディスク枯渇・他領域への影響を含む本番サイズでの試験は未実施。ローカルは 64 KiB に縮小した条件のみ）。なお `sending_queue.queue_size` はシリアライズ済みバイトの上限であり、bbolt のページ割り当て分のファイルサイズとは厳密には一致しない。
- Railway 上での Volume マウント・権限・ヘルスチェック実挙動・再デプロイ後の復旧（Railway にはまだデプロイしていない）。

## 5. Railway 適用後に行う検証の予定（承認後）

承認を得て `accept-deploy`（`environmentId: 9c5761c9-540e-4be7-bc45-b4dbe0cc7283` のステージング適用）を行うと、ステージングに含まれる `otel-wal-collector-poc` と専用 Volume だけがデプロイされる（既存の `web-comment-viewer` の設定変更は含まれないが、同一環境のステージング適用として扱うため事前報告としている）。

適用後の確認手順:

1. `environment-status` とデプロイメント状態で `otel-wal-collector-poc` が Online・ヘルス `/health` 通過を確認し、`web-comment-viewer` が無変更・Online のままかを確認する。ログに秘密値が出ていないことも確認する。
2. **合成ログ生成器を Collector へ接続する方法**: Collector は外部公開せず Private Networking（`http://otel-wal-collector-poc.railway.internal:4318`）でのみ受け付ける。アプリの `web-comment-viewer` を使わず合成ログだけを送るため、同じ Environment に短命の外部非公開テスト用コンテナ（`node:24-bookworm-slim` 上で `grafana-logs-gen.mjs` と同等のスクリプトを実行）を立てるか、一時的なプライベート実行手段を用いる。この補助コンテナの作成も適用・デプロイを伴うため、**本レポートの承認時に「合成ログ投入用の一時サービスを mac-stage に追加すること」を含めて承認を確認する**。
3. 合成ログ送信で Grafana Cloud 側が HTTP 200 を返す（Collector ログに export error が出ず、`otelcol_exporter_enqueue_failed_log_records` の増加やエクスポート失敗がない）ことを確認する。
4. Grafana Explore（Stack `https://fondpillow3177.grafana.net/`、Loki データソース）で以下のクエリを実行して目視確認する。閲覧用の Grafana サービスアカウントトークンはこちらには用意されていないため、画面での最終確認は利用者に実施してもらうか、読み取り専用トークンの提供があれば API（`/api/ds/query`）でも確認できる。
   - LogQL 例: `{service_name="cp-lt-grafana-poc"}` または `{service_name="cp-lt-grafana-poc"} |= "poc.grafana"`（OTLP の Resource Attribute `service.name` は Loki のラベル `service_name` に変換される。`poc.run_id`・本文・severity の保持形態（ラベル／structured metadata）も併せて確認する）
5. WAL 復旧（C）: 下流を 503 にするため Collector の宛先を一時的に 503 を返す模擬受信器（補助コンテナ）に向けてマーカー入り合成ログを送り、Volume 上に蓄積させてから、宛先を実 Grafana Cloud OTLP エンドポイントへ戻して Collector を再デプロイ（同じ Volume）し、新規送信なしに Grafana Explore へ以前のマーカーが到達するかを確認する。
6. 検証後の後片付け方針: 補助コンテナ・Collector サービス・Volume を残すか削除するかを利用者に確認してから行う（独断では削除しない）。

## 5-2. Railway 実施結果の追記（2026-12-29 07:11〜07:18 UTC）

- ステージング適用: `accept-deploy` 成功。`otel-wal-collector-poc` と Volume `otel-wal-collector-poc-data` が作成され、`web-comment-viewer` と `otel-wal-collector-poc` はともに Online・issues 0。Collector 起動ログは `file_storage`、`basic_auth/grafana_cloud`、`health_check`（`ready`）、永続キューの初期化を確認し、deprecated 警告・起動エラーなし。Volume も `/var/lib/otelcol` にマウントされた（`RAILWAY_RUN_UID=0` 指定により権限エラーなし）。
- A（実 Grafana Cloud への合成ログ送信）: 外部非公開の一時補助サービス（`node:24-bookworm-slim`、共有スクリプトで合成ログ送信と 503 モック受信を兼務）を `mac-stage` に追加し、`http://otel-wal-collector-poc.railway.internal:4318` へ INFO/WARN/ERROR 計 12 件（`RUN_ID=poc-railway-A-20261229a`、`service.name=cp-lt-grafana-poc`）を送信。補助サービスの受け取りは **HTTP 200 `{"partialSuccess":{}}`**、Collector 側の全ログ 100 件走査で `Exporting failed`・401・認証エラーは **0 件**（正常な Basic 認証で Export 処理が拒否されなかったことを裏付け）。**Grafana Explore 画面での最終目視確認は未実施**（確認クエリ: `{service_name="cp-lt-grafana-poc"}`、`RUN_ID` は `poc-railway-A-20261229a`）。
- B（認証失敗・Secret 非露出）: ローカル Docker から実エンドポイントへの不正認証で 401・Secret 露出 0 を確認済み。Railway 上では実 Secret を扱うログにダミーキー等を混入させる試験は行っていないが、Collector ログに Secret が出力されないことは A のログ走査でも確認。
- C（Railway Volume 上の WAL 復旧）: **未完了・検証不成立**。下流を 503 にして Collector 宛に試験用マーカー（`poc-railway-wal-0730`）を 9 件投入する手順を組んだが、補助サービスの送信ステップで `send-result` ログが出ず、Collector 再デプロイ時の `Loaded queue metadata` が `itemsSize: 0` だったため、キューへ投入された形跡がない。そのため「再デプロイ後に WAL から復旧して配信された」ことの確認にはなっていない（Collector 側の `Exporting failed` や Volume の読み書きエラーもログには出ていない）。Railway 上の WAL 復旧を確実に示すには、投入側を Collector へ確実に到達させる送信確認（例: 送信ジョブを完了コードで終了する One-off 実行や確認可能なジョブ構成）を別途行う必要がある。なお同条件のローカル Docker C は合格済み、かつ前回の `0.140.0` Collector でも同じ Railway Volume 方式で WAL 復旧は確認されている。
- C 実施中の一時変更の復元と後片付け: WAL 試験用に Collector の `POC_COLLECTOR_CONFIG` のみを一時変更していたが（`GRAFANA_CLOUD_*` 3 変数は一切触っていない）、試験後に元の `grafana-logs-poc.yaml` と同一内容へ戻して Online・SUCCESS を確認済み。補助サービス `otel-poc-helper` は削除済みで、現在の `mac-stage` のサービスは `web-comment-viewer` と `otel-wal-collector-poc` の 2 つ、`pendingWork` 空、staged changes なし。
- 残っているリソース: `otel-wal-collector-poc`（Online・Grafana Cloud 設定）と Volume `otel-wal-collector-poc-data`（1 GiB）は PoC 検証結果の確認用に残してある。外部公開ドメインはなし。

## 6. Outline Wiki との整合

確認したページ:

- [可観測性基盤（Pino・OpenTelemetry）｜仕様・実装設計](https://outline-wiki.pitamai.com/doc/ke-guan-ce-xing-ji-pan-pinoopentelemetry-shi-yang-shi-zhuang-she-ji-mjkPQpvOrP)（CP-LT・2026-12-26 策定）: 1（標準出力常時有効・OTLP は任意・外部テレメトリ障害を本体へ波及させない）および 16（OTLP 任意・Grafana Cloud または Collector 等へ送信可能・上限超過時は破棄を許容）と整合する。今回 Collector 側でも永続キュー上限・非ブロック・別サービス分離によって同じ方向を取っている。
- [LOG-D｜外部連携・障害分離](https://outline-wiki.pitamai.com/doc/log-d-wai-bu-lian-xie-zhang-hai-fen-li-CADh2MVTyp)（`siso-den` 配下の研究ノート）: D 案「標準出力のみ、外部収集は運用者任意。Collector 等は同梱しない」という方針。今回 Collector をアプリのイメージやプロセスに**同梱せず、Railway の独立サービスとしてだけ**動かす構成であり、この分離原則に反しない。なおこのページ自体は siso-den の研究記録であり、だんまくんの現行仕様の確定変更ではない。
- [研究凍結・不採用決定｜外部ログ転送（2026-12-26）](https://outline-wiki.pitamai.com/doc/2026-12-26-TMUjVcf2bC): アプリ内に外部転送の複雑なプロセス管理を抱え込む方式を凍結した記録であり、今回の「Collector 単体を別サービスで動かして Grafana Cloud 接続を試す PoC」とは対象が異なると判断した。Wiki の設計ページ自体は更新していない。

## 7. 再現手順（ローカル検証のみ・Railway には適用しない）

PowerShell / bash からリポジトリルートで実行する（Docker イメージ `0.167.0` と `node:24-bookworm-slim` を pull 済みであること）。

```bash
# 1. 構文検証（ダミー環境変数を与え、実際の秘密値は使わない）
docker run --rm \
  -e GRAFANA_CLOUD_INSTANCE_ID=dummy-instance \
  -e GRAFANA_CLOUD_API_KEY=dummy-key \
  -e GRAFANA_CLOUD_OTLP_ENDPOINT=https://example.invalid/otlp \
  -v "$PWD/tools/otel-poc:/poc:ro" \
  otel/opentelemetry-collector-contrib:0.167.0 validate --config=/poc/grafana-logs-poc.yaml

# 2. ローカル Docker 検証（A・B不正認証・C・D・停止・ヘルスを実行し、後片付けも自動実行）
node tools/otel-poc/grafana-logs-local-test.mjs

# 3. 個別に合成ログを送る場合の例
node tools/otel-poc/grafana-logs-gen.mjs http://127.0.0.1:4318 my-run-id 12
```
