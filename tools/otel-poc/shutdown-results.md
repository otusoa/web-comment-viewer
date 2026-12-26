## 公式Pino計装の終了試験（2026-12-26）

issues/poc-65、基準 f4dec23 上の未コミットPoC。Pino 10.4.0、instrumentation-pino 0.73.0、sdk-logs 3.2.0、exporter-logs-otlp-proto 0.303.0。採用保留。

### Docker

現行Dockerfileの同一イメージ（8bea10eaf3fb）を使用。隔離ネットワークで receiver.mts を読み取り専用マウントし、Node 24で `node receiver.mts timeout` を起動。アプリには合成の認証設定、空のSQLite、受信先 http://p65-slow:4318、OTEL_EXPORTER_OTLP_TIMEOUT=5000 を指定。resources.mjs を読み取り専用マウントし、NODE_OPTIONS=--import=/tmp/resources.mjs で観測。起動約2秒後に docker kill --signal=TERM を送信。各1回、時刻はUTC。

| OTEL_LOGS_EXPORTER | nitro.close | Docker FinishedAt | 経過 | 終了コード |
|---|---|---|---:|---:|
| none | 11:12:55.047 | 11:12:55.062 | 15 ms | 0 |
| otlp | 11:12:58.432 | 11:13:07.867 | 9435 ms | 0 |

有効時は11:12:57.812に送信開始。11:12:59.434にフックの待機を終了後もTCPSocketWrapとTimeoutが残った。11:13:02.828に最初の通信がタイムアウトし、同02.832に次の送信開始。07.837にタイムアウト、07.839にbeforeExit。SIGTERM送信からの総時間とは区別する。

### 公開APIでの切り分け

Windows Node 24.19.0。リポジトリ直下で `node tools/otel-poc/deadline.mts early` の末尾を各モードに変更。送信先はループバック、通常通信5000ms、バッチ処理30000ms。終了要求後にも標準出力に1件記録。時間はshutdown呼び出し直後から完了までの概算。

| モード | 条件 | リクエスト数 | ms |
|---|---|---:|---:|
| queued | 送信中に終了ログを追加してからshutdown | 2 | 9975 |
| early | shutdown後にだけ終了ログを記録 | 1 | 4952 |
| processor | earlyに加えexportTimeoutMillisを500msに設定 | 1 | 4959 |
| destroy | 1秒で専用Agentを破棄 | 2 | 6011 |
| retry | 503、Retry-After 3秒、1秒でAgentを破棄 | 2 | 2946 |

SDKのBatchLogRecordProcessorは送信中のexporter.forceFlushを待ち、残りを順次送る。処理側の期限はコールバックの待ち時間を制限するが、HTTP要求は中断しない。Exporterのshutdownも送信完了を待つ。実装上、HTTPのreq.setTimeoutは無通信期限で、再試行には別のタイマーがある。公開設定に実行中の通信と再試行を一括キャンセルするAPIは見つからなかった。Agent破棄後も再送を観測。Nitroのshutdown段階でprovider.shutdownを呼ぶ案は新規受付を止められるが、既存バッチと通信は残る。1秒以内の終了を保証できず本体への変更は見送り。

### メモリ

PowerShellで `node --expose-gc tools/otel-poc/probe.mts storm 1>$null`。同一プロセスで5万件を6回、各回forceFlush、1.5秒待機、明示GC。単位MiB。開始RSS 89。

| 回 | 投稿直後RSS | 待機後RSS | GC後RSS | GC後ヒープ |
|---|---:|---:|---:|---:|
| 1 | 168 | 180 | 180 | 16 |
| 2 | 230 | 242 | 241 | 16 |
| 3 | 234 | 244 | 243 | 16 |
| 4 | 234 | 244 | 244 | 16 |
| 5 | 231 | 240 | 240 | 11 |
| 6 | 230 | 240 | 240 | 11 |

受信は各回5バッチ。全件配信を示す数字ではない。後半のRSSは横ばいだが初期値には戻らず、標準出力のバッファも含む。長期安定性やOTLP単独の増分は未検証。終了要件未達のためDanbench、追加の機密情報試験、Grafana Cloud試験は保留。
