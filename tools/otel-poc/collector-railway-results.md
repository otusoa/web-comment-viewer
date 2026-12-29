# OpenTelemetry CollectorのRailway対応設計PoC

**構成Cを採用候補とする。** CP-LTのPino標準出力を維持し、希望する環境だけ既存のWorkerから別サービスのCollectorへOTLP/HTTPで送る。ComposeとRailwayで同じCollectorイメージと設定を使い、接続先・Volume・リソース制限は各環境で指定する。

`Pino → 標準出力（常時）`  
`Pino → 既存Worker → 私設ネットワーク上のCollector → 永続送信キュー → 外部受信先（任意）`

## 方式比較

| 評価軸 | A. Compose専用（既存filelog） | B. Railway専用（OTLP） | C. 共通Collector（OTLP） |
|---|---|---|---|
| 保守性 | Dockerログドライバーとファイル形式に依存。再作成時はマウント更新 | Railwayだけを保守。Compose対応時は別設定が必要 | パイプライン・イメージは共通。環境差はネットワークと起動設定に限定 |
| 導入容易性 | 対象コンテナのログパス取得と読み取り権限が必要 | Service追加、Volume、変数参照で導入 | Composeはオーバーレイ追加。Railwayは専用Serviceを作成 |
| 設定重複 | Compose単体では小。Railwayへ展開する場合に別パイプライン | Composeでも運用するとキュー・加工設定が二重化 | YAML・Dockerfileを共有 |
| 永続化 | Dockerログをバッファとして利用し、読み取り位置とWALも保存 | Collector受信後のWALをRailway Volumeへ保存 | 共通WALをCompose名前付きVolumeまたはRailway Volumeへ保存 |
| 移植性 | Dockerホストのログファイルへアクセスできる環境向け | OTLP設定は移植可能。導入手順はRailway固有 | OTLP/HTTP、Volume、環境変数を使える環境に移植できる |
| 運用コスト | Dockerディスク・Collectorリソース・ローテーション運用 | Railwayの常駐CPU・メモリ、Volume、外部送信と保管費 | 実行費は各環境で発生。保守するCollector設定は1系統 |

方式AではCollector停止中でもローテーション前のDockerログを回収できる。方式CはアプリからのOTLP受付が途切れた間のログを標準出力に残すが、復帰したCollectorへの自動再送は保証しない。Collector受信後のキュー復旧と、受信前に途切れたログの回収は別の要件になる。[既存filelog PoC](collector-separated-results.md)・[Collectorの耐障害性](https://opentelemetry.io/docs/collector/resiliency/)

## 共通設定

[collector-portable.yaml](collector-portable.yaml) と [collector-portable.Dockerfile](collector-portable.Dockerfile) を使う。OTLP/HTTPを `[::]:4318` で待ち受け、ヘルスチェックは `[::]:13133/health`。Collectorの公開ドメイン、TCP Proxy、Dockerのホストポート割り当ては不要。アプリ側の `/api/health` も独立している。Collectorのヘルスチェックはプロセスの準備状態を表し、下流障害やキュー逼迫は個別に監視する。[Collector設定](https://opentelemetry.io/docs/collector/configuration/)・[health_check拡張](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/v0.140.0/extension/healthcheckextension)

CP-LTではPinoの既存ルールで指定のトップレベル機密フィールドを除去し、例外は型だけにする。Collectorでは `service.name=cp-lt` で文字列の `event` があるログを選別し、メッセージをイベント名に置き換えて任意のログ属性を破棄する。時刻とseverityは保持する。アプリで新たに追加するメッセージ・ネスト属性に機密情報を入れないこと、`event` に固定のイベント名を使うことは統合時の確認項目。内部OTLP受信にはアプリ認証を設定せず、同じ環境にデータ送信を許可できるサービスだけを置く前提とする。[Railway Private Networking](https://docs.railway.com/networking/private-networking/how-it-works)

## Compose導入

CP-LTはWorker方式を含むビルドを使用する。PoCブランチで試す場合は `docker build -t cplt:collector-poc .` でビルドする。既存のベースComposeが参照する配布タグでWorkerが使えることは別途確認する。

通常のCompose利用では、CP-LTの既存 `.env` に加え、下表のCollector用変数をシェルまたはCompose用 `.env` に設定する。同一Composeネットワーク上のCollectorを `http://collector:4318/v1/logs` で参照するオーバーレイを適用する。

```powershell
docker compose -f compose.yaml -f tools/otel-poc/collector-portable.compose.yaml up -d --build
```

Collectorなしの運用は従来どおり `docker compose up -d` とし、アプリのOTLP変数は外すか `OTEL_LOGS_EXPORTER=none` にする。ログ送信を止める場合、WALの滞留を先に確認する。通常の構成変更ではWAL Volumeを保持する。

## Railway導入

1. このDockerfileでCollectorイメージをビルドして、承認済みのレジストリに配置する。Railwayの対象Project・Environmentで **Docker Image** をソースとする独立Service `collector` を作り、イメージタグまたはdigestを指定する。プライベートレジストリの資格情報はRailwayのレジストリ設定で管理する。[Railway Services](https://docs.railway.com/services)
2. Collector ServiceだけにVolumeを接続し、マウント先を `/var/lib/otelcol` にする。PoCイメージは書き込み権限を揃えるためUID 0で動く。Railwayでマウントの有無・書き込み可否を確認する。ビルド時やPre-deploy時からVolumeを利用できる前提にはしない。[Using Volumes](https://docs.railway.com/volumes)
3. Collectorの変数を設定し、HTTP Healthcheckを `/health`、`PORT=13133` とする。レプリカは1、同一リージョンの単一配置、Serverlessは無効。再起動ポリシーは `On Failure` を起点に運用要件に合わせる。Replica Limitsに0.5 vCPU・256 MiB相当を設定できるか利用プランと画面で確認する。[Railway Healthchecks](https://docs.railway.com/deployments/healthchecks)・[Cost Control](https://docs.railway.com/pricing/cost-control)・[Volumes](https://docs.railway.com/volumes/reference)
4. 公開ドメインやTCP Proxyを作らずCollectorを起動する。CollectorとCP-LTを同じEnvironmentに置き、CP-LT側の `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` に `http://${{collector.RAILWAY_PRIVATE_DOMAIN}}:4318/v1/logs` を指定する。次に `OTEL_LOGS_EXPORTER=otlp` を設定して適用する。旧EnvironmentではIPv6だけの場合があるため両待受を `[::]` にした。CP-LTにCollectorのヘルス依存や起動順の指定は追加しない。[Private Networking](https://docs.railway.com/networking/private-networking/how-it-works)・[Variables](https://docs.railway.com/variables)
5. 検証環境で受信確認後、送信先を止め、キューにログが入った状態でCollectorを再起動または再デプロイする。**同じVolumeとexporter ID**で復旧し、テストログの到着、再送数、CP-LTのヘルスを確認する。Volume付きServiceは1レプリカで、同じVolumeを複数デプロイが同時利用できないため、再デプロイ中のCollector受信停止を許容する。CP-LTを標準出力のみに戻す場合はOTLP変数の変更を適用する。[Volumesの制約](https://docs.railway.com/volumes/reference)

Railwayの従来の `railway.toml` / `railway.json` は公式に非推奨。IaCを使う場合は `.railway/railway.ts` でイメージ、ヘルスチェック、Volumeのマウントを管理できる。導入時は `railway config plan` で既存CP-LTやVolumeへの変更を事前レビューし、認証情報はRailway Variablesで管理する。PoCでは既存Projectを管理下に移す設定の適用はしていない。Railwayの起動単位はServiceとし、ComposeオーバーレイはDocker用とする。[Config as Code](https://docs.railway.com/config-as-code)・[Infrastructure as Code](https://docs.railway.com/infrastructure-as-code/reference)・[Railway CLI](https://docs.railway.com/cli)

### 環境変数

| 設定先 | 変数 | 内容 |
|---|---|---|
| CP-LT | `OTEL_LOGS_EXPORTER` | `otlp` の明示指定時のみ送信。従来運用は未設定または `none` |
| CP-LT | `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` | Composeでは `http://collector:4318/v1/logs`。Railwayでは上記の参照式 |
| CP-LT | `OTEL_EXPORTER_OTLP_TIMEOUT` | PoCの送信試行目安は `3000` ms。終了時は既存Workerの1秒予算が別途適用される |
| Collector | `PORT` | ヘルス用の `13133`。OTLPは固定の `4318` |
| Collector | `GOMEMLIMIT` | `128MiB`。Goのソフト目標 |
| Collector | `CPLT_OTLP_DESTINATION` | 必須。下流のOTLPベースURL。Exporterが `/v1/logs` を付加する。外部向けはHTTPS |
| Collector | `CPLT_OTLP_AUTHORIZATION` | 受信先が要求する完全なAuthorization値。Composeはローカルの環境変数、Railwayではシークレットとして登録。認証なしのローカル試験は空 |

## WAL・容量管理

- リクエスト上限1 MiB、永続送信キュー64 MiB相当（`sizer: bytes`、シリアライズ後）、送信コンシューマー1。受付後のバックプレッシャーが分かるよう別のメモリ内バッチ処理は挟まない。リトライ可能な失敗は1〜30秒のバックオフ、各送信処理の最大再試行時間24時間。永久エラーでは破棄され、応答喪失では重複し得る。[Exporter Helper](https://github.com/open-telemetry/opentelemetry-collector/tree/v0.140.0/exporter/exporterhelper)
- メモリは256 MiBのコンテナ上限を起点とする。Collectorの `memory_limiter` は192 MiB、スパイク幅48 MiB（ソフト閾値144 MiB）、1秒間隔。高負荷時に拒否されたログはWALへ入らない。[Memory Limiter](https://github.com/open-telemetry/opentelemetry-collector/tree/v0.140.0/processor/memorylimiterprocessor)
- WALの論理容量と実ディスク使用量は別。Volumeは512 MiB以上を初期目安とし、プランで利用可能な容量と実測で決める。Volume使用率70%で調査、85%で拡張を準備し、Queue使用率も監視する。下流停止許容時間の初期見積りは「64 MiB ÷ 加工後の流入バイト毎秒」。DBファイルの確保領域やメタデータ、ファイルシステム、将来のコンパクション作業領域を別に見込む。[File Storage拡張](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/v0.140.0/extension/storage/filestorage)・[Railway Volumes](https://docs.railway.com/volumes/reference)
- Queueが満杯なら追加を拒否する。ディスクが不足したら下流の復旧とVolume拡張を優先し、逼迫が続く場合はCP-LTのOTLPを一時停止して標準出力を継続する。WALファイルは稼働中に削除せず、復旧後に配信と空き容量を確認する。DBが自動縮小すると仮定しない。必要な場合は、バックアップと余剰領域を確保した検証環境でコンパクションを試してから導入する。
- 監視の対象は `otelcol_exporter_queue_size` / `otelcol_exporter_queue_capacity`、`otelcol_exporter_enqueue_failed_log_records`、`otelcol_exporter_send_failed_log_records`、Volume使用量。内部メトリクスの収集経路とアラートは統合時に用意する。ヘルスが200でも滞留・書き込み失敗は起こり得る。[Collectorの耐障害性](https://opentelemetry.io/docs/collector/resiliency/)

## 検証結果

2026-12-29、Docker Engine 29.10.2のLinuxコンテナで確認。CP-LTは既存Workerを含む `cplt:collector-poc`、Collectorは共通Dockerfileを使用。

| 項目 | 結果 |
|---|---|
| Collectorなし | OTLP無効で起動し、ComposeのCP-LTヘルスがHealthy。OTLP明示有効でもCollector未起動のままHealthy |
| Collector停止中 | 強制停止中にCP-LTを再起動してHealthy。停止中の `nitro.start` と `venue.restored` は標準出力で確認。復旧後にこの停止中の2件の自動再送は観測せず |
| Docker内のRailway向け接続設定 | `collector.railway.internal` のDNSエイリアスを持つIPv6対応のComposeネットワークで、IPv6アドレス直指定の `/health` とOTLP送信がHTTP 200 |
| WAL復旧 | 下流未起動時にアプリ起動ログ2件とOTLP模擬イベント1件を受付。SIGKILL後にCollectorコンテナを再作成し、同一の名前付きVolumeからキューを復元。下流で3件を確認 |
| Collectorヘルス | ComposeでHealthy。ネットワーク越しに `/health` は200、存在しないパスは404。下流未起動中にも `/health` は200 |
| 設定の共通化 | 共通Dockerfileを単独ビルドし、同じ設定をComposeのイメージにも使用。Docker上でメモリ256 MiB、0.5 CPU、Collectorのホストポート割り当てなしを確認 |
| 機密除去 | CP-LTのLoggerからCollectorの加工を経由せずテスト受信器に直接送信し、パスワード・トークン・例外本文のマーカーが標準出力と受信データに出ないことを確認。Collectorの加工では模擬メッセージ・任意属性のマーカーが下流に含まれないことを確認 |

### ローカル再現

本体の設定ファイルや運用データを使わない隔離Composeプロジェクトで実行する。ローカル試験の変数は合成値を指定する。

```powershell
docker build -t cplt:collector-poc .
$env:POC_ADMIN_PASSWORD = 'portable-poc-local-only'
$env:POC_BETTER_AUTH_SECRET = 'a' * 40
$env:POC_VENUE_ENCRYPTION_KEY = 'ab' * 32
$env:CPLT_OTLP_DESTINATION = 'http://backend:4318'
$poc = @('-p', 'cplt-portable-test', '-f', 'compose.yaml', '-f', 'tools/otel-poc/collector-portable.compose.yaml', '-f', 'tools/otel-poc/collector-portable.local-test.compose.yaml')
$env:POC_LOGS_EXPORTER = 'none'
docker compose @poc up -d --wait cp-lt
$env:POC_LOGS_EXPORTER = 'otlp'
docker compose @poc up -d --wait cp-lt
docker compose @poc up -d --build --wait collector
docker compose @poc restart cp-lt
docker compose @poc logs collector
```

1. 下流は停止したままCollectorログの再試行を確認する。`docker compose @poc kill -s SIGKILL collector` で強制停止する。
2. Collector停止中に `docker compose @poc restart cp-lt`。CP-LTのヘルスと `nitro.start` の標準出力を確認する。
3. `docker compose @poc up -d backend` に続けて `docker compose @poc up -d --wait --force-recreate collector`。Collectorのキュー復元と、`docker compose @poc logs backend` の `nitro.start` / `venue.restored` を確認する。
4. 試験終了後は `docker compose @poc down -v` で試験プロジェクトのデータを削除する。

## 本体統合の判断材料

Railway実環境は未検証。隔離したRailway Environmentで、イメージ取得、変数参照と私設DNS、公開経路無しでのヘルス判定、Volumeマウントと権限、実際の再起動・再デプロイ時のWAL復旧、Replica Limits適用、Collector停止時のアプリ挙動を確認する。Grafana Cloud等への実接続、TLS・認証エラー、容量枯渇、Danbenchでの負荷・リソース比較も未検証。既存のWorker終了試験とfilelog PoCは比較資料として保持する。[Workerの終了試験](shutdown-results.md)・[filelog PoC](collector-separated-results.md)

統合前に、Collectorが受信できない間の外部ログ欠落を許容できるかを判断する。停止中も外部ログの自動回収が必須なら、今回の共通OTLP方式だけでは要件を満たさない。アプリ側の情報除去範囲と下流検索に必要な属性、キューの実測保持時間、アラート運用を決めた上で採否を判断する。
