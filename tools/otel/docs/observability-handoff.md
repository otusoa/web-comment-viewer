# CP-LT Observability ローカル引き継ぎ

OpenCodeでこの作業を再開するときは、最初に [AGENTS.md](../../../AGENTS.md) とこのページを読む。開発状況と設計判断は [可観測性基盤｜製品化計画・PoC検証記録](https://outline-wiki.pitamai.com/doc/ke-guan-ce-xing-ji-pan-zhi-pin-hua-ji-hua-poc-jian-zheng-ji-lu-twQ9D0DBt9) と照合する。コードと試験は現行ブランチを確認してから扱う。

## ローカル運用の再開地点

- Docker Composeを第一の運用環境とする。製品Composeは `tools/otel/Dockerfile` からCollectorをビルドし、WALの初期化と設定ファイルの配置をイメージに含める。既存のPhase 1-D設定、Exporter ID、WALパスを使用する。
- Collectorなし・あり、受信認証、模擬下流503、Volumeを保持した再作成後の再送は [Compose検証記録](phase3e-compose-results.md) を参照。
- 検証用Grafana Cloud Stackには、数字のOTLP Instance IDを指定した再試行で3件の送信成功を確認し、利用者提供のGrafana Explore画面で同じ3件の表示も確認した。公開GHCRイメージを使う運用では、OTLP対応のタグで同じ手順を確認する。現時点のソースはComposeからローカルビルドできる。[ローカル運用手順](../README.md)
- Railwayの計画と既存のPoC結果は履歴として参照する。

## 2026-12-29時点の引き継ぎ記録

- 2026-12-29、Phase 3-Eの優先度1（ローカルDocker Compose統合）を実装・検証し、コミット `dc9f9d3` としてpush済み。内容は [Phase 3-Eの検証記録](phase3e-compose-results.md) を参照。
- 製品 `compose.yaml` に任意の `otel` プロファイルとしてCollector（Phase 1-D設定の再利用）とWAL初期化コンテナを追加した。既定のCollectorなし導入は変わらない。Collectorなし・あり・誤認証・停止復帰をローカルDockerで実測検証済み。
- Railway `mac-stage` 向けの [Phase 3-E適用計画](phase3e-railway-plan.md) を、GitHub `issue/poc-65` の `f78139f` とOutlineのPhase 1-B・1-D記録に照合して更新した。公式 Contrib 0.167.0には `/bin/sh` がないため、同じCollectorサービスに初期化ラッパーを持たせる。新規VolumeのWAL子ディレクトリだけを10001:10001・0700にしてから権限を落とす。
- [Dockerfile](../collector-railway.Dockerfile) と [起動スクリプト](../collector-railway-entrypoint.sh) を追加し、固定したContrib 0.167.0とAlpineからローカルで `linux/amd64` ビルドを確認した。下流503で滞留させた合成ログは、SIGTERM・SIGINTそれぞれで終了コード0とgraceful shutdownを確認後、同じVolumeに再接続したCollectorから再送された。`POC_COLLECTOR_CONFIG` は復旧用に保持する。Grafana既存Sealedのトークンスコープと対象Stackは要確認。
- 配布準備はローカルビルドまで。配布先・公開範囲を決め、公開後のdigestでPullを確認する。依頼者の承認後にmac-stageの現状再照会と段階適用を行う。Collectorの終了猶予は30秒案。mac-stageでの権限・停止猶予・WAL再送、アプリ実ログのGrafana到達、HTTP・WebSocket・標準出力の継続は未検証。
- 次のロードマップ項目は **Phase 4のSecurity-aware Logging設計**。認証、認可、セッション、運用操作、レート制限、Origin検証、WebSocket、インフラの各イベントについて、イベント名・Severity・許可属性・記録条件・機密情報の扱いを定義する。新しい実装フェーズは依頼範囲を確認して着手する。
- Collectorから独立したPino標準出力、Allowlist投影、任意のOTLP、キュー上限、Nitro標準ライフサイクルを維持する。Phase 4では既存イベントと呼び出し箇所を先に棚卸しする。
- Railway `mac-stage` は引き継ぎ時の読み取り照会で `web-comment-viewer` と `otel-wal-collector-poc` が `SUCCESS`、保留変更なし。Phase 1-C試験Volume `otel-phase1c-restart-data` は未接続のまま保持されている。Collector設定や本番環境を変更する場合は、個別の依頼と承認を確認する。

## Phase 2・Phase 3の到達点

2026-12-29時点の実装基準は `issue/poc-65` の `e0120e9`。Phase 2は設計完了、Phase 3-A〜3-Dは指定範囲の実装・検証完了。正式なCompose・Railwayの配備統合と本番展開は未着手。

| フェーズ | コミット | 確認したこと |
| --- | --- | --- |
| Phase 2：統合設計 | — | Pino・Allowlist投影・Logs SDK・Worker・有限キューを再利用。標準出力は常時維持し、OTLPは明示的に有効化。アプリの起動、HTTP、WebSocket、ヘルスをCollectorから独立させる。 |
| Phase 3-A：ロガーとSDK初期化 | `cdb8cca` | Allowlist投影を標準出力とOTLPで共用。時刻・属性・Severityを対応付け、SDK初期化失敗時も本番ビルドのHTTP・WebSocketが継続。 |
| Phase 3-B：Workerと有限キュー | `3bc174d` | 送信中を含め2,048件・概算2 MiB・保持60秒。同時1バッチ・既定最大256件。満杯時はOTLPの新着を破棄。公式Exporterが一時エラーを再試行し、アプリは最終失敗したバッチを再投入しない。Worker異常終了後はそのプロセスのOTLPを停止。 |
| Phase 3-C：OTLP通信と認証 | `894f6a5` | 公式HTTP/Protobuf、Basic認証、環境変数とSecretファイル。ローカルComposeで認証なし・誤認証は401、正常は200。256件の非圧縮バッチは1 MiB未満。Grafana Exploreで合成ログの到達を利用者が確認。 |
| Phase 3-D：障害・終了処理 | `e0120e9` | Nitroのshutdown・closeで同じ冪等な終了処理を共有。OTLP待機予算は1秒。期限に達すると送信中・待機中のレコードを解放しWorkerを終了。障害・高負荷のLinux Docker試験9ケースとSIGTERM試験7ケースが成功。 |
| Phase 3-E：Compose・Railway統合 | `dc9f9d3`＋計画書 | ローカルComposeのCollectorなし・あり・誤認証・停止復帰を検証済み。Railway向けはWAL初期化方式とPhase 1-D設定の再利用をローカルで確認。mac-stage適用は要承認。Phase 1-D構成での実Grafana到達は未検証。 |

Phase 3-Dの既存実行結果は `pnpm test` で17ファイル・82件成功、サーバーとテストの型検査成功。無応答のSIGTERM試験では、Workerの停止を含むOTLP終了処理は最大1,007 ms、コンテナの実終了は最大1,038 ms。1秒は送信待ち予算であり、実終了時間には後始末を含む。Railway上での実終了時間は未検証。

### Grafana到達確認

2026-12-29 17:26:41.116 JST、利用者がGrafana ExploreのLokiデータソースで `nitro.start` を確認。アプリの公式Exporterが生成した合成Protobufを非公開の一時サービスから既存の `mac-stage` PoC Collectorへ投入し、CollectorはHTTP 200・部分拒否0件を返した。検索条件は `{service_name="cp-lt"} | service_version="phase3c-1798532800270"`。この確認で使ったのは既存PoC Collectorへの試験経路であり、Phase 1-D候補の受信認証はローカルComposeで検証した。一時サービスは削除済み。

### 保留事項

- SDK公開APIから部分成功の拒否件数を取得できない。`exporterSucceeded` はExporterが成功を返したバッチ内のレコード数で、全件受理・Grafana到達の根拠には使わない。
- RailwayでPhase 1-D候補を使う正式な構成、新旧実トークンの交換、常設通知、既存root所有WALの移行は未検証。既存 `mac-stage` PoCは製品構成に切り替えていない。
- Phase 1-Cの終了コード137の状態・通知問題、Phase 1-Dで後回しにした容量・ディスク・複合障害試験は残課題として維持する。

## 実装と手順の参照先

- [ログ投影](../../../apps/server/utils/log-policy.ts)、[SDK初期化・標準出力・終了処理](../../../apps/server/utils/logger.ts)、[有限キュー](../../../apps/server/utils/bounded-logs.ts)、[Worker](../../../apps/server/utils/otlp-worker.ts)、[Nitroフック](../../../apps/server/plugins/logger.ts)
- [Collector運用・認証設定](collector-phase1d.md)、[Collector YAML](../collector-phase1d.yaml)、[Phase 3-E Compose統合の検証](phase3e-compose-results.md)、[Phase 3-E Railway統合計画](phase3e-railway-plan.md)
- [キューテスト](../../../apps/server/tests/bounded-logs.test.ts)、[Exporterテスト](../../../apps/server/tests/otlp-worker.test.ts)、[本番ビルド統合テスト](../../../tests/production.test.mts)
- [CP-LTの既存仕様・実装設計](https://outline-wiki.pitamai.com/doc/ke-guan-ce-xing-ji-pan-pinoopentelemetry-shi-yang-shi-zhuang-she-ji-mjkPQpvOrP)

現行の送信経路は `OTEL_LOGS_EXPORTER=otlp` で有限キューを使う。`CPLT_OTLP_BUFFER=bounded` は必須ではない。HTTP/Protobufの送信先は `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` を優先し、共通の `OTEL_EXPORTER_OTLP_ENDPOINT` も使える。認証ヘッダーは標準OTel変数または `CPLT_OTLP_HEADERS_FILE`。両方式を併用すると外部送信は無効になる。旧PoC文書にある別経路、設定値、未確認表記は各試験時点の記録として扱う。

## 再検証コマンド

基本の確認は `pnpm test`、`pnpm server:typecheck`、`pnpm exec tsc -p tests`。Collector統合を再検証するときは [Phase 3-E Compose統合の手順](phase3e-compose-results.md) を使用し、ローカルの隔離ネットワークと模擬受信器を使う。初期の負荷・終了試験は [再編前のGit履歴](https://github.com/otusoa/web-comment-viewer/tree/005020f1815f9319e83ef13173075b375aa6f592/tools) を参照する。
