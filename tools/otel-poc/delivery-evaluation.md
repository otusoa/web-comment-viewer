# OTLP配送性能とRailway復旧の評価

この文書はPoC当時の記録。現在の有効化条件とRailway 0.167.0の後続検証は [Observability開発の引き継ぎ](observability-handoff.md) とリンク先のWikiを参照する。

2026-12-29、基準コミット `5c1a6e0dd5bbf11a713be99cb92167d99f3fd2de`。配送性能はローカルDocker、接続とWALはRailwayの `mac-stage` で確認した。

## 正常応答時の配送

Nitroの試験ルートから許可済みの同一イベントを3秒間投入した。受信器は各OTLP要求に10 msの人工遅延を入れてHTTP 200を返す。キュー上限2,048件・概算2 MiB、同時送信1バッチ、起動待ち10 msを固定。値は各条件1回の観測で、通常運用のログ発生率を測った値ではない。

| 投入速度 | 投入数 | 最大バッチ | 受信数 | 満杯破棄 | キュー最大件数 |
|---|---:|---:|---:|---:|---:|
| 1,000件/s | 3,000 | 32 / 128 / 256 | 各3,000 | 各0 | 40 / 50 / 40 |
| 5,000件/s | 15,000 | 32 | 8,288 | 6,712 | 2,048 |
| 5,000件/s | 15,000 | 128 / 256 | 各15,000 | 各0 | 各200 |
| 12,000件/s | 36,000 | 32 | 8,896 | 27,104 | 2,048 |
| 12,000件/s | 36,000 | 128 | 22,016 | 13,984 | 2,048 |
| 12,000件/s | 36,000 | 256 | 36,000 | 0 | 944 |

既定値を256件に変更した。有限キューは引き続き `CPLT_OTLP_BUFFER=bounded` を明示したときだけ有効。`CPLT_OTLP_BATCH_SIZE` は比較・切り分け用で、32〜256の整数を指定できる。並列送信数やキュー上限は拡大していない。受信器はレコード数を計数しており、この正常系の重複を一意ID単位で検証したものではない。

## Worker異常終了後の方針

現段階では**プロセス内の自動再起動を行わず、標準出力とHTTPを継続**する方針とした。Worker異常終了を標準エラーの `worker_stopped` で識別し、同じイベントが連続して発生しても通知の配送をOTLPに依存させない。再開は原因確認後に通常のアプリ再デプロイ・再起動で行う。旧Workerの送信中バッチは成功応答が未確認であり、待機分を含めて新プロセスに自動再送しない。実際の可用性判断では既存の稼働中セッションへの影響を確認する。下流の一時停止とWorker自体の異常終了は別の障害とし、下流停止には既存の有限キューとバックオフが働く。

## メモリ会計

5,000件/s、15,000件の同一入力。単位はMiB。RSSはWorkerを含むアプリプロセス、HeapとExternalはメインスレッド。ピークは同一時点とは限らない。

| 構成 | 開始RSS | 最大RSS | 最大Heap | 最大External | 最大キュー会計 |
|---|---:|---:|---:|---:|---:|
| 標準出力のみ | 89.6 | 101.1 | 25.1 | 4.6 | — |
| OTLP 32件 | 119.9 | 146.0 | 35.3 | 4.8 | 0.764 |
| OTLP 128件 | 120.1 | 145.3 | 32.6 | 4.7 | 0.075 |
| OTLP 256件 | 120.0 | 145.1 | 32.6 | 4.7 | 0.075 |

256件バッチでは、標準出力のみより開始RSSが約30.4 MiB、ピークが約44 MiB高い一方、キュー会計は最大78,200 B。取込を始める前から差があるため、差を待機ログの容量には帰属できない。同じOTLP構成では、バッチを大きくするとキュー会計が十分の一になってもピークRSSの差は約0.9 MiBだった。会計値は本文・属性のUTF-8長と1件256 Bの見積り。WorkerのV8ヒープ、SDK・Nodeの初期化、シリアライズやHTTPの一時割り当て、標準出力の滞留、GC実施時点を個別には計測していない。実メモリの上限としては、アプリプロセスのRSSを運用環境で別途観測する。

## mac-stageの手順

既存の `web-comment-viewer` と同じRailway環境に、外部公開のない専用サービス `otel-wal-collector` と `otel-wal-probe` を追加した。Collectorは公式Contribイメージと既存の設定を使用し、`/var/lib/otelcol` に試験専用Volumeを接続。送受信用の合成イベント以外にアプリのデータを流さない。[Private Networking](https://docs.railway.com/networking/private-networking/how-it-works)・[Volumes](https://docs.railway.com/volumes/reference)・[Collector設定](https://opentelemetry.io/docs/collector/configuration/)

検証用受信器は [railway-wal-probe.mjs](railway-wal-probe.mjs)。まず `POC_BLOCK=1` で下流が503を返す間に `POC_SEND=1` で一度だけマーカーを送信する。Collectorを同じVolume付きで再デプロイし、永続キューを読み直したことを確認してから、受信器を `POC_BLOCK=0`、`POC_SEND=0` で再起動する。新規の送信を止めた状態でマーカーが受信されれば、送信元再送と区別してWALの復旧を確認できる。

### mac-stageの検証結果

2026-12-29 06:19〜06:21 UTC（1回の観測）。下流を503で遮断（`POC_BLOCK=1`）した状態でマーカー `poc.macstage.wal` を一度だけ送り、CollectorがHTTP 200で受理し、受信器には `{"stage":"blocked","matched":true}` の拒否が繰り返し観測された。その後、同じVolumeを接続したままCollectorを再デプロイし、受信器を `POC_BLOCK=0`、`POC_SEND=0`（新規送信なし・受信のみ許可）へ切り替えた。06:21:18.251 UTCに `{"stage":"received","matched":true}` が1件記録され、送信元の再送ではなくCollector側のWALから復旧して配信されたことを確認できた。

検証後は専用サービス `otel-wal-collector`・`otel-wal-probe` とVolume `otel-wal-mac-stage`を削除済み。`mac-stage` には既存の `web-comment-viewer` のみが残り、Online・異常報告0件・保留中の変更なしを再確認している。アプリ本体の負荷・終了試験はローカルDockerで行っており、この実環境検証はCollectorのWAL復旧のみを対象とする。

## 再現と判断

```powershell
docker build --target build -t cplt:bounded-build .
docker build -f tools/otel-poc/nitro-load.Dockerfile -t cplt:bounded-load .
$env:POC_RUN = 'performance'
node --test tools/otel-poc/nitro-bounded-load.mts
Remove-Item Env:POC_RUN
node --test tools/otel-poc/nitro-bounded-load.mts
```

GitHubコネクタで基準SHAに紐づくActions実行を照会した結果は0件。Push実行の成功は未確認で、ローカル試験結果と区別する。
