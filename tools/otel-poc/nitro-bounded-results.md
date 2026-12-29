# ログの機密情報対策と公式OTLP Exporterの有限キュー

この文書はPoC当時の記録。Phase 3以降のOTLP有効化・終了処理・試験結果は [Observability開発の引き継ぎ](observability-handoff.md) を参照する。

2026-12-29、`issue/poc-65`。既存のJSON送信試作とfilelog PoCは比較資料として保持した。今回の送信経路は **Pino → ログの投影 → OpenTelemetry Logs SDK → 有限キュー → 既存Worker → 公式OTLP/HTTP Protobuf Exporter**。

## 機密情報対策

[log-policy.ts](../../apps/server/utils/log-policy.ts) に登録したイベント名・定型文と、型を検査済みの運用属性だけをPinoに渡す。任意のメッセージ、オブジェクト・配列、例外本文・スタック、自由形式の識別子は通過させない。未登録のイベント名は `log.unclassified` に置き換える。現在の登録済みイベント名と定型文は維持し、接続IDなどの自由形式の属性は出力から外した。ログの公開APIはレベル別のメソッドだけとし、任意のchildバインディングや後付け属性を入れるPinoのインスタンスは公開しない。

対策はPinoの出力整形・OTel計装の送信より前に適用する。Collectorの加工を通さず、標準出力と公式Protobufの直接受信で、ネストしたpassword・token、配列内cookie、Authorization、任意本文、Errorのmessageとstackの全マーカーが出ないことを確認した。受信器へ少なくとも1回送信したこと、標準出力に登録済みイベント名と未登録イベントの代替名が出ることも確認した。標準キューと有限キューの両方で実行した。[検証スクリプト](recovery-redaction.mts)

適用範囲はCP-LTのロガー。Nitro標準エラーハンドラーや依存ライブラリが直接出力するログ、環境変数に運用者が設定する値はこの投影を通らない。登録済みイベントを増やす場合は、イベント名・定型文・属性をこの方針に沿ってレビューする。

## キューとExporter

`OTEL_LOGS_EXPORTER=otlp` と既存のエンドポイント設定に加え、`CPLT_OTLP_BUFFER=bounded` を指定した場合だけ実験的な有限キューを使う。既存の標準キューは比較・切り戻し用に利用できる。CollectorやComposeの共通イメージ設定に変更はない。

- 旧試作の32 MiB固定領域を事前確保せず、投影済みSDKレコードを件数2,048件、概算2 MiBまで保持する。送信中も上限に含め、上限超過は新着を破棄する。有限キュー利用時は、投影済み属性からSDKへ直接記録する。満杯時はPinoの標準出力を継続し、SDK側のレコード生成を省く。バイト数は本文・属性のUTF-8長にレコードごとに256 Bを足した会計値で、V8とWorkerを含むRSSの上限ではない。
- 公式Exporterに渡すのは同時に最大1バッチで、バッチ上限は既定256件（`CPLT_OTLP_BATCH_SIZE` で32〜256件の整数を指定可能）。通常の試行は1.5秒を設定し、残り保持時間に1.5秒の余裕がないレコードは送らない。60秒の保持期限内で250 ms〜2秒の指数バックオフを使う。公式Exporter内部の再試行も有効なため、アプリ側の失敗カウンターはSDKの試行すべてを数えるものではない。
- 公開結果の失敗コードからはHTTP恒久失敗・一時失敗を完全に区別できない。期限まで再試行し得る。成功値はExporterによる成功判定であり、受信側の部分成功や配送の重複がないことまでは保証しない。
- Worker異常終了を検知したら待機ログを破棄し、そのプロセスでのOTLP送信を停止する。標準出力とヘルスチェックは利用できる。状態遷移と終了集計はアプリの標準エラーに出力し、OTLPに依存しない。終了時は従来どおり1秒の予算で送信を止め、残ったWorkerを終了させる。

## 再現

```powershell
pnpm exec tsc -p tools/otel-poc
pnpm --filter server typecheck
docker build -t cplt:bounded-logging .
docker build --target build -t cplt:bounded-build .
docker build -f tools/otel-poc/nitro-load.Dockerfile -t cplt:bounded-load .
node --test tools/otel-poc/nitro-bounded-load.mts
$env:POC_IMAGE = 'cplt:bounded-logging'
node --test tools/otel-poc/docker-shutdown.mts
```

機密情報試験は以下を実行する。`CPLT_OTLP_BUFFER=bounded` を外して標準キューでも実行する。

```powershell
$repoPath = (Get-Location).Path
docker run --rm --network none --mount "type=bind,source=$repoPath,target=/repo,readonly" -e NODE_PATH=/app/.output/server/node_modules -e CPLT_OTLP_BUFFER=bounded cplt:bounded-logging node /repo/tools/otel-poc/recovery-redaction.mts
```

負荷ルートは専用の試験Dockerfileだけが追加する。試験は内部Dockerネットワークで行い、アプリ・模擬受信器を外部公開しない。Workerの強制終了注入も試験専用のpreloadだけで行う。既存の終了試験B・C・Dは、3件目の起動ログを出した後、定時送信が始まる前にSIGTERMを送るよう試験用preloadから同期する。アプリの負荷・終了試験はローカルDockerで行い、Railwayの実環境検証は対象外とする（Railway `mac-stage` でのCollector側WAL復旧の検証は [配送性能とRailway復旧の評価](delivery-evaluation.md) を参照）。

## Nitroの実測

DockerのLinuxコンテナ、Nitroの本番ビルドに試験ルートを足した構成（この表はバッチ32件だった時点の測定）。各条件1回。入力の256 B・16 KiBは除去対象の属性と本文のサイズで、Protobufをそのサイズに水増しした試験ではない。ピークRSSは送信元プロセス全体、HeapとExternalはメインスレッドのサンプル。終了時間はSIGTERMからNodeの終了イベントまで。失敗応答での観測数は試行の延べ数で、送信成功として扱わない。

| 入力 | 受信先 | ピークRSS / Heap / External MiB | CPU ms | 負荷ログ受信または試行観測 | 負荷ログ破棄 | 終了 ms |
|---|---|---:|---:|---:|---:|---:|
| 300,000件・256 B | 正常 | 302.1 / 121.4 / 4.9 | 26,498 | 68,064 | 231,936 | 32 |
| 300,000件・256 B | 無応答 | 300.6 / 130.7 / 4.9 | 15,445 | 174（未確認） | 300,000 | 1,062 |
| 300,000件・256 B | 503 | 295.6 / 135.2 / 4.9 | 9,967 | 145（未確認） | 300,000 | 1,023 |
| 100,000件・16 KiB | 正常 | 272.2 / 99.9 / 4.9 | 5,389 | 24,192 | 75,808 | 18 |
| 100,000件・16 KiB | 無応答 | 255.0 / 88.1 / 4.9 | 3,049 | 58（未確認） | 100,000 | 1,020 |
| 100,000件・16 KiB | 503 | 259.3 / 92.0 / 4.9 | 2,496 | 29（未確認） | 100,000 | 1,017 |
| 100,000件・16 KiB | Worker強制終了 | 235.0 / 100.3 / 4.9 | 2,087 | 0 | 100,000 | 13 |

7ケースですべての負荷中ヘルス確認がHTTP 200。Workerの強制終了を1回検知し、その後も通常のHTTP処理が継続した。キュー高水位は2,048件・800,799 B。無応答と503では、1秒の打ち切りに加えてWorkerやNitroの終了処理があり、プロセス終了まで最大1,062 msだった。既存試験の観測許容を含む閾値1,500 ms以内。

固定32 MiBの事前確保は解消したが、Pinoによる試験全件の標準出力を含むNitroプロセスのRSSは最大302.1 MiB。SDK生成を満杯時に省略する前の同じ試験では最大301.0 MiBで、RSSの低下は確認できなかった。正常応答でも急激な投入は大量の破棄を起こすため、今回の結果は負荷に対して有限であることの確認であり、本番での配送率の見積もりには使わない。

既存の終了試験A〜G、ビルド済み成果物に対するVitest 14ファイル・57件、サーバーとPoCの型チェックが通過した。
