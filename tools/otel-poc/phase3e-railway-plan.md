# Phase 3-E：Railway mac-stage統合の事前調査と適用計画（未適用）

2026-12-30、Railway APIの読み取り照会のみで実施。**本計画は依頼者の承認を得るまで適用しない。** production環境は照会・変更ともに行っていない。前提となるローカルCompose統合は [Phase 3-E Compose統合の検証](phase3e-compose-results.md) を参照。

## 現在の構成（読み取り時点）

プロジェクト `attractive-prosperity`、環境 `mac-stage`（`asia-southeast1-eqsg3a`、レプリカ1）。

| 項目 | web-comment-viewer | otel-wal-collector-poc |
| --- | --- | --- |
| ソース | GitHub `otusoa/web-comment-viewer` ブランチ `issue/poc-65`（push済み `dc9f9d3` を2026-12-29 09:02Zにデプロイ） | 公式イメージ `otel/opentelemetry-collector-contrib:0.167.0` |
| Volume | `web-comment-viewer-volume-IHdF` 5,000 MB → `/data` | `otel-wal-collector-poc-data` 1,024 MB → `/var/lib/otelcol` |
| Healthcheck | `/api/health` | `/health`（timeout 35s） |
| Restart Policy | 既定 | `NEVER`（PoCのまま） |
| ドメイン | `test-danmakun.ptmi.jp`（:8080） | なし（非公開） |
| 変数 | ADMIN_*・BETTER_AUTH_*・DATABASE_URL・TURNSTILE_* 等。OTLP系なし（OTLP送信はオフ） | `POC_COLLECTOR_CONFIG`（env埋め込みYAML、値は非公開で未読み取り）、空の `PHASE1A_COLLECTOR_CONFIG`、`RAILWAY_RUN_UID`、`PORT`、`GOMEMLIMIT`、Grafana系 |
| Sealed | なし | `GRAFANA_CLOUD_API_KEY`（既存・再利用候補） |

未接続Volume: `otel-phase1c-restart-data`（1,024 MB、Phase 1-C試験のWAL保持分）。両サービスとも保留中のステージ変更0件。

## 適用計画

### Collector（otel-wal-collector-poc を製品構成へ切替）

- Start command: `--config=env:POC_COLLECTOR_CONFIG` → `--config=env:PHASE1D_CONFIG`。内容は [collector-phase1d.yaml](collector-phase1d.yaml) と同一（Railway向け構文はPhase 1-Dで `validate --config=env:PHASE1D_CONFIG` が終了コード0）
- Restart Policy: `NEVER` → `ON_FAILURE`・最大2回（Phase 1-Cで自動復旧・上限停止・手動復旧を検証済み）
- `RAILWAY_RUN_UID` = 10001（非root）
- Sealed Variables 追加: `CPLT_OTLP_HTPASSWD`（受信Basic認証・bcrypt）
- 変数追加: `PHASE1D_CONFIG`・`GRAFANA_CLOUD_INSTANCE_ID`・`GRAFANA_CLOUD_OTLP_ENDPOINT`。削除候補: `PHASE1A_COLLECTOR_CONFIG`
- Volumeは**新規作成**（例 `otel-collector-wal` 1,024 MB）。旧 `otel-wal-collector-poc-data` にはPoC時代のroot所有WALが残る可能性（Phase 1-Bで「root所有WALの移行は前提に含めない」）。旧Volumeは削除せず未接続で保持

### アプリ（web-comment-viewer）

- 変数追加: `OTEL_LOGS_EXPORTER=otlp`、`OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=http://otel-wal-collector-poc.railway.internal:4318/v1/logs`、`OTEL_EXPORTER_OTLP_LOGS_HEADERS`（**Sealed**、`authorization=Basic%20<URLエンコードしたBase64値>`）
- それ以外の設定は変更なし

### 変数・Secretsの一覧

| サービス | 変数 | 操作 | Sealed |
| --- | --- | --- | --- |
| collector | `PHASE1D_CONFIG` | 追加（phase1d.yaml本文） | - |
| collector | `CPLT_OTLP_HTPASSWD` | 追加（bcrypt 1行） | する |
| collector | `GRAFANA_CLOUD_INSTANCE_ID` / `GRAFANA_CLOUD_OTLP_ENDPOINT` | 確認・必要なら更新 | - |
| collector | `GRAFANA_CLOUD_API_KEY` | 既存Sealedを再利用候補。スコープが `logs:write` 限定か要確認。理想は新トークン発行→新旧併存→切替（phase1d.mdの交換手順） | 既存 |
| collector | `PHASE1A_COLLECTOR_CONFIG` / `POC_COLLECTOR_CONFIG` | 削除／空化 | - |
| app | `OTEL_LOGS_EXPORTER` / `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` | 追加 | - |
| app | `OTEL_EXPORTER_OTLP_LOGS_HEADERS` | 追加 | する |

秘密値を設定ファイル・起動引数・診断ログへ出さない。

## デプロイ順序とロールバック

1. Grafanaトークンのスコープ確認（新規発行する場合は注入先をCollectorのみに限定）
2. 新規Volume作成 → WAL権限の初期化（Phase 1-B方式）
3. Collectorを `PHASE1D_CONFIG` でデプロイ → `SUCCESS` と `/health` を確認。アプリはOTLP無効のまま
4. 模擬送信で受信認証の401/200を確認（`grafana-logs-gen.mjs` 等のPoC資産を再利用）
5. アプリにOTLP変数を追加して再デプロイ → Grafana到達確認
6. ロールバック: アプリのOTLP変数3つを削除して再デプロイすれば即時に標準出力のみへ戻る。Collectorは独立しており残置可。Collector戻しは前デプロイ（snapshot保持）へRedeploy

## 想定される障害と対策

| 障害 | 影響 | 対策 |
| --- | --- | --- |
| Collectorダウン | OTLP送信失敗・キュー滞留（最大60秒保持後破棄） | HTTP・WebSocket・標準出力は継続（Phase 3-D＋ローカルCompose試験で実証済み）。ON_FAILURE 2回で自動復旧、以降は手動Restart |
| Grafana側503/認証エラー | CollectorのWAL滞留・再試行24h | ヘルスは維持。キュー使用量とExport失敗を `:8888/metrics` とログで監視 |
| アプリの認証ヘッダー誤り | Collectorが401拒否、OTLPのみ喪失 | アプリは継続。htpasswdとの突合で修正 |
| WAL権限不一致 | Collector起動失敗（EACCES） | Phase 1-Bで再現済み。初期化手順を先に実施 |
| 開催中のアプリ再デプロイ | 入場セッション切断 | mac-stageは試験環境だが、既存セッションへの影響はデプロイ前に確認 |

## Grafana到達確認の手順

1. `test-danmakun.ptmi.jp` で管理者ログイン等の実際の操作を実行し実イベントを発生させる
2. Grafana Explore → Loki → `{service_name="cp-lt"}`（必要なら `| json | event="nitro.start"`）
3. 到達したら時刻・件数を記録。SDKの `exporterSucceeded` は部分拒否件数が取得できず全件到達の根拠にならないため、Exploreでの実確認を必須とする（Phase 3-Cと同じ手順）

## 未解決事項（適用前に確認する）

- **WAL権限初期化の具体的な実行方法が未確定**。Phase 1-Bで「起動時に専用ディレクトリだけ初期化→降格」と記録があるが、Contrib公式イメージでのワンライナー実装（シェルの有無）は未確認
- **`POC_COLLECTOR_CONFIG` の中身が読み取れない**（値は非公開）。現在のPoC Collectorの受信認証の有無等は履歴からの推定
- 既存 `GRAFANA_CLOUD_API_KEY` のスコープ不明。`logs:write` 限定でない場合は新トークン交換手順に従う
- 終了コード137の通知問題・Railway上のアプリの実終了時間は未検証
- アプリの再デプロイでmac-stageの既存入場セッションが失われる
