# Phase 3-E：ローカルDocker Compose製品統合の検証

## 2026-12-30の再検証

Windows 11、Docker Desktop 29.10.2、Compose v5.8.1で、初期化コンテナを省いたCollectorイメージを検証した。Composeプロジェクトを分け、Collectorありの試験は既存の検証用ComposeとダミーSecretで行った。起動・実Grafana確認の手順は [ローカル運用ガイド](../README.md) を参照。

| 試験 | 観測結果 |
| --- | --- |
| Collectorなし | cp-ltのみ起動。ヘルス200、`nitro.start` を標準出力で確認 |
| Collectorあり | アプリのOTLPバッチが模擬下流の `/v1/logs` に到達。Collectorのホスト側ポート割当なし。実行ユーザーは `10001:10001` |
| ソースからの起動 | `docker compose --profile otel up --build --wait` に検証用の上書きを適用し、両イメージのビルドと模擬下流への到達を確認。Collectorイメージ単体でも `docker run` でヘルス200 |
| 受信認証 | 認証なし・誤認証は401。正認証では受信処理に進み、不正なテスト本文に400 |
| Collector停止・再起動 | Collector停止中にアプリのヘルス200。Collectorを再起動し、Collectorのヘルス200を確認 |
| 下流503 | アプリのヘルス200。Collectorが503を再試行し、永続キューに458バイトが残った |
| WAL保持・再送 | `wal/` が0700、WALファイルが0600、いずれも所有者は10001:10001。アプリを停止して `down` 後も同じVolumeが残った。下流を200に戻してCollectorと模擬下流だけを再作成すると、2レコードが送信され、キューは0になった |
| GHCRの公開 `latest` | Pull、Collectorなしでの起動とヘルス200を確認。OTLP有効化の試験では模擬下流への追加送信を確認できず。ローカル運用手順では現行ソースのComposeビルドを使用できる |
| 実Grafana Cloud | 検証用Stackの接続設定とトークンが未提供のため未実施 |

## 2026-12-29の初回検証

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

## 現行の確認手順

Grafanaへの到達確認は [ローカル運用ガイド](../README.md) の製品Composeで行う。初回検証で使用したダミーSecretと模擬下流の構成は [当時の検証結果と再現手順](https://github.com/otusoa/web-comment-viewer/blob/ab396464504ff196ebc279a5d86c130fc78c418a/tools/otel/docs/phase3e-compose-results.md) を参照。

### Grafana Cloud実接続の試行

`local-compose-20261229185849` では、アプリのヘルス200とCollectorの受信3件を確認した。Grafana CloudのゲートウェイはHTTP 401を返し、Collectorの送信成功は0件、失敗は3件だった。設定されたユーザー名がGrafana CloudのOTLP Instance IDの数字形式に一致していなかったため、修正後に再試行する。Exploreでの到達確認は保留。

`local-compose-20261229190142` の再試行では、数字のOTLP Instance IDを実行時に指定した。このプロセス環境変数が `.env` のAccess Policy IDより優先された。Collectorは3件を受信し、Grafana Cloudの `/otlp/v1/logs` への送信成功3件、キュー0を確認した。同じサービスバージョンでGrafana Exploreを検索した結果、`nitro.start`、`venue.created`、`admin.created` の3件が表示された（利用者提供の画面で確認）。
