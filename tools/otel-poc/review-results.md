## 5f9ecf5 の独立レビュー追試

2026-12-26、issues/poc-65、対象 5f9ecf5e57504b3f956340ee0a4fcb934e81af71。採用保留。試験用の終了フックと開発用観測プラグインは撤去した。

### 1. 終了遅延

Dockerの現行版 9c457b4eb432 と比較版 c72f89bb6cef。前回の [環境](shutdown-results.md) で無応答、通信期限5000ms、起動約2.3秒後にコンテナ内から時刻を記録して直ちにPID 1へSIGTERMを送った。総時間は送信直前からDocker FinishedAtまでの近似で、実際のNode終了後のコンテナ処理も含む。各1回、UTC、全て終了コード0。

| 条件 | 送信直前 | nitro.close | FinishedAt | 総時間 | HTTP件数 |
|---|---|---|---|---:|---:|
| 無効 | 11:23:33.438 | 33.457 | 33.472 | 34ms | 0 |
| 現行 | 11:23:37.029 | 37.049 | 45.353 | 8324ms | 2 |
| 早期停止 | 11:23:51.205 | 51.226 | 55.624 | 4419ms | 1 |

比較版ではNitroのshutdownフックからprovider.shutdownを先に開始し、closeでの待機制限は維持。両方の標準出力にnitro.closeが残った。現行は送信中のバッチが終わった後に待機バッチを送った。早期停止版では追加送信なし。実行ごとに先行通信の経過時間が異なるため時間差全体を終了ログのコストとはみなさない。停止前に他のログが待機していれば早期停止でもflush対象になる。

### 2. 依存

pnpm -r why @opentelemetry/sdk-logs と同 exporter-logs-otlp-proto、pnpm --filter server why、Docker成果物のserver/package.jsonを照合。ルートdevDependencyのpino-opentelemetry-transport 5.0.0が旧Exporter群0.301.2とSDK 3.1.1を引き込む。shutdown.mtsとlegacy/logger.tsの再現専用。アプリでは不要。互換性未確認の上書きや削除はしていない。

本番成果物はPino 10.4.0、instrumentation-pino 0.73.0、API 1.10.0、SDK Logs・resources・core 3.2.0、instrumentation・OTLP proto・base・transformer 0.303.0のみ該当。sdk-metrics 3.2.0も間接依存として含むがMetricsの初期化は追加していない。

### 3. ライフサイクル

リポジトリ直下で node tools/otel-poc/lifecycle.mts に次のモードを指定。

- disable では既存Loggerのdisable前後の2件がInMemoryに届き、disable後に作った新規Loggerの1件は届かなかった。標準出力は全3件。既存Loggerの停止には使えない。
- reload では同一JS環境でshutdown後にモジュールを再評価。グローバルProviderと新規Providerの一致は初回true、2回目false。標準出力2件、受信は初回のみ。登録結果の確認が必要。
- invalid ではログ固有URLの不正値があっても有効な共通URLで受信。初期化例外とは異なる。隔離DockerでSDKディレクトリを空のtmpfsで覆うとMODULE_NOT_FOUNDで起動失敗。startLogsの例外時に標準出力へ戻す処理はない。

node tools/otel-poc/nitro.mts dev --reload の実行中に一時プラグインを更新。初回の観測では同じPIDでWorker 1→2→4、各登録true、旧closeと新規起動を確認。途中でfetch handler未検出によるWorker再起動が1回あり、旧タイマーの重複発火は観測せず。初回は試験子プロセスの期限で最後のhealthが失敗したため時間管理を修正。長期のリソース残存は未判定。

再試験では一時プラグインの追加・削除で2回再構築した。両方で終了・起動バッチを受信。再構築中に3秒以内にhealth応答を得られない区間があったが、その後200に復帰し、最終確認も成功した。

### 4. SDK単独試験

node tools/otel-poc/deadline.mts の各モード。送信中の1件を確認してから終了。queuedではその直前にさらに1件記録。Windows Node 24.19.0。shutdown完了までの概算でありプロセス終了時間ではない。

| モード | 処理 | HTTP件数 | ms |
|---|---|---:|---:|
| early | Batch | 1 | 4954 |
| queued | Batch、追加あり | 2 | 9968 |
| simple | Simple | 1 | 4954 |
| queued-simple | Simple、追加あり | 2 | 5046 |
| cancel-batch | Batch、1秒で試験用fetchを中断 | 1 | 1007 |
| cancel-simple | Simple、試験用Exporter.shutdownで即中断 | 1 | 1 |

Simpleでも無応答通信が残る。Batchは待機分を直列に送るため増幅する。試験用ExporterはOTLP変換も再試行も行わず、AbortControllerによる切り分け専用。実装採用の根拠にはしない。

### 5. メモリ

PowerShellで node --expose-gc tools/otel-poc/memory.mts ok stdout 1>$null のモードと出力先を変更。各条件別プロセス、5万件×6回、各回flush・1.5秒待機・GC。failはHTTP 500即答で、無応答・再試行とは別。instrumentは計装のみでProviderなし。discardはPinoの出力先だけを空のwriteに交換。各OTLP条件は累計30リクエスト。全件配送試験ではない。

| 構成 | 初期RSS | 標準出力時のGC後RSS 1→3→6回目 | 6回目ヒープ | 6回目外部 | discardの6回目RSS |
|---|---:|---|---:|---:|---:|
| Pino | 79.1 | 125.0→157.5→154.1 | 6.7 | 15.9 | 81.1 |
| 計装のみ | 85.1 | 128.2→160.3→155.6 | 10.2 | 14.8 | 88.2 |
| OTLP正常 | 89.9 | 132.0→230.9→228.1 | 10.5 | 16.7 | 100.2 |
| OTLP障害 | 89.8 | 132.6→230.8→225.4 | 14.7 | 14.3 | 100.4 |

単位MiB。[全48回の測定値](memory-results.csv)。出力先でRSSが大幅に変化した。process.stdout.writableLengthは観測時0で、Pinoの出力先内部のバッファ量を直接示さない。RSS差をすべてバッファに帰属させることはできない。ヒープ・外部メモリ・RSSは加算不可。後半は横ばいだが、長期リークの有無は判断できない。
