# Observability

| 配置 | 内容 |
| --- | --- |
| [collector-phase1d.yaml](collector-phase1d.yaml) | 製品用Collectorの共通設定。Composeはファイルをマウントし、Railwayでは同じ本文を `PHASE1D_CONFIG` に渡す |
| [collector-railway.Dockerfile](collector-railway.Dockerfile)・[起動スクリプト](collector-railway-entrypoint.sh) | Railway向け。マウント後にWALディレクトリを初期化し、UID/GID 10001のCollectorへ切り替える |
| [validation/](validation/) | CIで使うWorker異常終了フィクスチャー、Phase 3-Eの検証用Compose・模擬下流・合成ログ生成器 |
| [docs/](docs/) | Collector運用、Railway計画、引き継ぎ、Phase 3-EのCompose統合記録 |

## ComposeとRailway

[製品Compose](../../compose.yaml) の `otel` プロファイルは公式Collectorイメージを使用し、初期化コンテナでWALディレクトリを用意する。RailwayではVolumeがCollectorサービスの起動時にマウントされるため、専用DockerfileのEntrypointで初期化する。どちらも共通YAMLを使用する。

- [Collector運用・認証設定](docs/collector-phase1d.md)
- [Railway mac-stage適用計画・ビルド手順](docs/phase3e-railway-plan.md)
- [Observability開発の引き継ぎ](docs/observability-handoff.md)

- [Phase 3-E Compose統合の再現手順と検証結果](docs/phase3e-compose-results.md)

初期PoCの設定、スクリプト、検証・設計記録は [再編前のGit履歴](https://github.com/otusoa/web-comment-viewer/tree/005020f1815f9319e83ef13173075b375aa6f592/tools) にある。
