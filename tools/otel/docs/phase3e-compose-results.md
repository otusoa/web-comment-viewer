# Phase 3-E：ローカルDocker Compose製品統合の検証

Phase 3-Eの優先度1（ローカルCompose統合）の実装と検証記録。基準は `issue/poc-65` のHEAD `3520585` に本変更を加えた作業ツリー（未コミット）。Railway統合と実Grafana Cloudへの到達確認は対象外。

## 構成

製品 [compose.yaml](../../../compose.yaml) に任意の `otel` プロファイルとしてCollectorを追加した。既定の `docker compose up` はcp-lt単体のまま変わりない。Collectorの設定は [Phase 1-DのYAML](../collector-phase1d.yaml) をそのまま使う。

- `otel-collector`：Contrib 0.167.0、UID/GID `10001:10001`、`on-failure:2`。WAL用の名前付きVolume `otel-collector-wal`、Compose Secrets（Grafanaトークン・htpasswd）。ポートはCompose内部ネットワークのみで外部に公開しない
- `otel-collector-init`：プロファイル使用時に1回だけ実行し、WALディレクトリを `10001:10001`・0700で初期化する。Collectorは `service_completed_successfully` で待つ。再実行しても既存WALの権限を壊さない
- アプリ側のOTLP有効化は `.env` の `OTEL_LOGS_EXPORTER` 等で行う。`.env.example` に設定例を追記した

検証環境の `.env` にTurnstile開発テストキーがあると本番ビルドのアプリが起動に失敗する（既存仕様）。検証ではテスト用上書きで `TURNSTILE_ENABLED=false` を指定した。

## 検証

2026-12-29、Windows 11 + Docker Desktop 29.10.2 / Compose v5.8.1。アプリはHEAD相当をローカルビルドした `cplt:phase3e` を使用（GHCRイメージのPullを含む起動は未確認）。Collectorの送信先は実Grafana Cloudの代わりに模擬OTLP受信器（[phase3e-mock-downstream.mjs](../validation/phase3e-mock-downstream.mjs)）、Secretsはダミー値。ダミーSecretには実運用の値を使っていない。

| 試験 | 条件 | 結果 |
| --- | --- | --- |
| A：Collectorなし | プロファイル未使用・OTLP無効 | ヘルス `{"status":"ok"}`、Pino標準出力（`nitro.start`・`venue.restored`）維持、OTLP関連の出力なし |
| B：統合起動 | `--profile otel`・OTLP有効・正認証 | init正常終了 → Collector ready → アプリからCollectorがBasic認証で受理 → 模擬下流に3件到達。アプリは `exporterSucceeded>0`・失敗0 |
| C：誤認証 | アプリの認証ヘッダーを誤値に | Collectorは401で拒否（無認証も401、正認証は通過＝ボディ不正の400で判別）。アプリはヘルス200・標準出力継続 |
| D：Collector停止・復帰 | Collectorをstopした状態でアプリ再起動 | 停止中もヘルス200・標準出力継続・`/ws/public` が426で応答。復帰後に滞留ログが60秒保持期限内で模擬下流へ遅延配送 |
| WAL権限 | Volumeを実確認 | `wal/` は `10001:10001`・0700、WALファイルは0600・所有者10001 |
| initの冪等性 | 再 `up` | initがexit 0、既存WALの権限を維持 |

## 未検証事項

- 実Grafana Cloudへの実ログ到達。実トークンの発行と確認が必要
- GHCR公開イメージ（`CP_LT_IMAGE_TAG`）をPullする既定手順での起動
- WebSocketの実接続（入場セッションを伴うUpgrade完了）。426応答とPhase 3-DのLinux試験による間接確認のみ
- 下流503（Grafana側障害）と `docker compose down` 時のWAL保持。Phase 1-Dの既存結果で代替
- Railway mac-stageへの統合（Phase 3-Eの後続）

## 再現

`PHASE3E_SECRET_DIR` にダミーSecret（Grafanaトークン1行・bcrypt形式のhtpasswd）を配置し、`PHASE3E_APP_AUTH` に `base64(cplt-app:<パスワード>)` を指定する。htpasswdは `docker run --rm httpd:2-alpine htpasswd -bnBC 10 cplt-app <パスワード>` で作れる。

```powershell
docker build -t cplt:phase3e .
$env:PHASE3E_SECRET_DIR = '<ダミーSecretのディレクトリ>'
$env:PHASE3E_APP_AUTH = '<base64(cplt-app:パスワード)>'
$env:CP_LT_PORT = '18081'
# Collectorなし（従来導入と同じ条件）
docker compose -p phase3e-a -f compose.yaml -f tools/otel/validation/phase3e-compose-test.yaml up -d
# Collectorあり
$env:PHASE3E_OTLP = 'otlp'
docker compose -p phase3e-b -f compose.yaml -f tools/otel/validation/phase3e-compose-test.yaml --profile otel up -d
# 誤認証は PHASE3E_APP_AUTH を誤値にして cp-lt を --force-recreate
# 後片付け
docker compose -p phase3e-b -f compose.yaml -f tools/otel/validation/phase3e-compose-test.yaml --profile otel down -v
```
