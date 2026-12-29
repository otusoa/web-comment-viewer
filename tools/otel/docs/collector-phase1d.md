## Phase 1-Dの構成

Phase 3-Dまでの実装状況、Grafanaの到達確認、再開地点は [Observability開発の引き継ぎ](observability-handoff.md) を参照する。

Collector Contrib 0.167.0をUID/GID `10001:10001` で実行する。送信キューは論理上限64 MiB、単一コンシューマー、`file_storage`・`fsync: true`、満杯時は待機せず拒否する。OTLP受信は非公開ネットワークに限定し、送信元ごとの資格情報を持つBasic認証を要求する。htpasswdはbcrypt形式を使用する。Basic認証を使う通信はRailway Private Networkingまたは同一ホストの専用Composeネットワークに限定する。ホストをまたぐ経路ではTLS等の保護を別途設計する。Grafanaへの送信はStackのHTTPS OTLPベースURLを使う。

### 起動とSecretの注入

- **Compose**。[製品Compose](../../../compose.yaml) の `otel` プロファイルを使用する。`GRAFANA_CLOUD_INSTANCE_ID`、`GRAFANA_CLOUD_OTLP_ENDPOINT`、Grafanaトークンファイルのパス `CPLT_GRAFANA_TOKEN_FILE`、htpasswdファイルのパス `CPLT_OTLP_HTPASSWD_FILE` を指定する。両ファイルはホスト上でアクセスを制限し、実行UIDから読める権限にする。リポジトリルートで `docker compose -f compose.yaml --profile otel up -d` を実行すると、初期化コンテナが専用Volume内の `wal` を `10001:10001`・0700で用意する。監視プロセスは同じComposeネットワークに接続する。
- **Railway**。同じYAMLを設定変数で渡せる。専用Volume、非公開ネットワーク、`/health`、Defaultのポート13133、上限付き `ON_FAILURE` を設定する。新規VolumeはPhase 1-Bで確認した方式で専用ディレクトリの権限だけ整え、Collectorを起動する前に降格する。 `GRAFANA_CLOUD_API_KEY` と `CPLT_OTLP_HTPASSWD` はCollectorサービスに限定したSealed Variableで注入し、送信先とインスタンスIDを別に設定する。この製品候補の設定注入方法はローカルで構文確認済み。Railway上では専用Volume、非root起動、上限付き再起動の既存PoC結果を参照する。
- **交換**。Grafanaトークンは対象Stack・環境に限定したAccess Policyの `logs:write` のみを付与する。新しいトークンを注入し、同一Volume・同一ストレージパス・同一Exporter IDのまま再起動する。合成ログの到達と送信失敗の解消を確認してから旧トークンを失効させる。受信認証は新旧のユーザーを一時併存させ、切替確認後に旧ユーザーを除く。トークンやパスワードの値を設定ファイル、起動引数、診断ログへ出さない。

### 最小の監視

監視用の別プロセスから `http://otel-collector:13133/health` と `http://otel-collector:8888/metrics` を確認する。Railwayでは同じEnvironment内のCollectorのPrivate DNSを使う。このCompose構成は監視先を提供する。監視プロセスと通知先の導入は運用時に行う。

- ヘルス応答が途絶えたら、デプロイ状態、再起動履歴、Volumeのマウントを確認する。Railwayの `SUCCESS` 表示だけで稼働を判定しない。
- ヘルスが正常でも、キューの `otelcol_exporter_queue_size / otelcol_exporter_queue_capacity` が増加し続ける場合は、標準エラーのExport失敗と下流の状態を確認する。`otelcol_exporter_enqueue_failed_log_records` の増加は投入失敗として扱い、再試行中のログと区別する。
- ディスク使用量はRailwayの `railway.volume.usage` と `railway.volume.size`、またはComposeのVolumeを載せるファイルシステムの `df` で確認する。WALファイルサイズとキューの論理容量は別々に記録する。専用Volumeは1 GiB級を起点とし、検証開始時に少なくともキュー上限の2倍に相当する128 MiBの空きを確保する。これは初期の運用目安で、WAL増幅やコンパクション領域の上限を保証する値ではない。
- 下流503では再試行とキューを監視する。ヘルスが維持されていればCollector再起動を優先しない。恒久認証エラーでは設定とトークンを確認する。再起動上限に達した場合は、原因解消後、既存Volumeを維持してRestartする。

### 確認結果

2026-12-29、隔離したDocker Composeネットワークで実施した。外部通信先の代わりに模擬OTLP受信器とダミーSecretを使用。

| 条件 | 結果 |
| --- | --- |
| 64 MiB設定 | 実行中のメトリクスで67,108,864バイトを確認 |
| 受信認証 | 認証なし・誤認証は各401。正規の認証は200・部分拒否0件。模擬下流でファイル注入された送信Secretによるバッチを1件受理 |
| 64 KiB縮小設定・下流503 | 90件ずつ4回の投入は200、503、503、503。キュー37,062バイト、投入失敗270件、ヘルス200。Collectorログで下流503を確認し、ダミーSecretの露出なし |
| WALとVolume | 非root所有のWALを確認。ファイルサイズ131,072バイト。DockerのVolumeが載るファイルシステム使用率は7%。Railwayの既存PoC Volumeは1,024 MB、前回の平常時サンプルは約1.70% |
| Railway向け設定変数 | 非rootのローカルCollectorで `validate --config=env:PHASE1D_CONFIG` が終了コード0 |

実Grafanaトークンの交換、新設定を使ったRailway実配信、常設の通知経路は未実施。64 MiBと512 MiBの性能比較、本番相当のディスク枯渇、WALコンパクション、終了コード137の通知問題、網羅的な障害試験、複雑な自動復旧は後続課題として追跡する。

## Phase 3-Cのアプリ送信設定

- `OTEL_LOGS_EXPORTER=otlp` と `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=http://otel-collector:4318/v1/logs` を指定する。アプリは公式OTLP/HTTP Protobuf Exporterを使う。
- Basic認証は `OTEL_EXPORTER_OTLP_LOGS_HEADERS` または共通の `OTEL_EXPORTER_OTLP_HEADERS` で設定する。形式は `authorization=Basic%20<URLエンコードしたBase64値>`。Base64値は送信用のユーザー名とパスワードをコロンで結んだ値から作る。資格情報はアプリからCollectorへの受信用とし、Grafana送信トークンと分ける。
- Compose Secretで渡す場合は、同じ形式の認証ヘッダー1行を収めたファイルをアプリだけにマウントし、`CPLT_OTLP_HEADERS_FILE` にそのパスを指定する。標準ヘッダー環境変数との併用、読み取り失敗、形式不正ではOTLPのみ無効になる。ファイルは起動時に読むため、交換後はアプリを通常の手順で再起動する。
- SDKの公開コールバックには部分成功の拒否件数がない。`exporterSucceeded` はExporterが成功を返したバッチ内のレコード数として扱い、Collectorの全件受理やGrafana到達の確認には使わない。
