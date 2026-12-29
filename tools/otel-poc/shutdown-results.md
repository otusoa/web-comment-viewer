## Issue #75 のDocker終了試験（2026-12-29）

基準 `12e46c965270fd7a947e9e2ee1cacb1763cfd355` の `issue/poc-65` に、既存PoCと今回の変更を適用した。Docker Engine 29.10.2、Linux x64、Node 24.24.0、Nitro 3.0.26122300、Pino 10.4.0、Logs SDK 3.2.0、OTLP HTTP/protobuf Exporter 0.303.0。イメージIDは `sha256:f89e0c9ff7e959b862ab7dc2552e13389797f0898a1b35bd80e3aba3e08dc824f`。

### 再現

リポジトリ直下で実行する。ランナーはNodeのテストランナーを使い、各ケースで新しいコンテナと空のSQLiteを作る。隔離ネットワークで受信側を起動し、外部への接続やホストへのポート公開を行わない。WebSocket接続なし。通常のOTLP通信設定は5,000ms、終了予算は1,000ms。

```sh
docker build -t cplt:p75-worker .
node --test tools/otel-poc/docker-shutdown.mts
```

NodeをコンテナのPID 1として起動し、`docker kill --signal=TERM` を実行。受信時刻はテスト用プリロードのSIGTERMリスナーで記録する。Nodeの終了イベント、Dockerの `State.FinishedAt`、SDKの終了処理とWorker終了を待った区間（`otlp.shutdown.complete.durationMs`）を個別に計測する。ランナーは自然終了経路の `beforeExit`、最終状態と終了コードも確認する。受信側はHTTP数とProtobuf内のログ数を集計する。観測用のタイマーは `unref()` 済み。

### 結果

同一イメージで各ケース1回。時間はms。未確認はOTLP成功応答を得ていない試験ログ数で、B〜Gの各ケースは起動ログ3件を送信対象とした。

| ケース | 条件 | Node終了イベント | コンテナ終了 | flush・Worker終了 | HTTP回数 | 未確認 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| A | OTLP無効 | 17 | 31 | — | 0 | 0 |
| B | 200即応、終了時にflush | 90 | 110 | 75 | 1 | 0 |
| C | 350ms遅延応答、終了時にflush | 434 | 451 | 420 | 1 | 0 |
| D | 無応答、終了時にHTTP送信開始 | 1,035 | 1,070 | 1,009 | 1 | 3 |
| E | 無応答HTTP送信中にSIGTERM | 1,022 | 1,049 | 1,006 | 1 | 3 |
| F | 200受信完了後にSIGTERM、終了中に `nitro.close` | 22 | 39 | 7 | 1 | 0 |
| G | 503、`Retry-After: 3` の待機中にSIGTERM | 1,019 | 1,035 | 1,006 | 1 | 3 |

全ケースでコンテナは `exited`、終了コード0、OOMなし。D/EはWorker内の `TCPSocketWrap` を観測し、期限で受信側の接続が応答未完了のまま閉じた。GはSIGTERM後もWorkerの再試行待ちタイマーを観測し、期限でWorkerが終了、2回目の送信は発生しなかった。全ケースの `beforeExit` と `exit` ではメインスレッドに標準出力・標準エラーの `PipeWrap` のみ。終了後のWorkerリソース一覧は取得せず、`terminate()` の完了、受信側の切断と実プロセス終了を突き合わせた。全ケースで `nitro.close` はPinoの標準出力にあり、OTLPには含まれなかった。

### 未送信ログ

終了開始より前にSDKが受け付けたログは1秒の予算内でflushする。期限時は進行中の通信と再試行待ちをWorker終了で打ち切り、未処理のバッチも送らずに破棄する。永続化と再起動後の再送は行わない。送信済みの本文でも成功応答がなければ配信は未確認。Pinoの標準出力は引き続き出力され、終了開始後の新規ログの出力先も標準出力となる。試験の終了閾値は1,500ms。実測は隔離環境でのOTLP終了経路を対象とし、アプリ全体の終了時間は他の終了フックや実行環境にも依存する。

### 品質検証

```sh
docker build --target build -t cplt:p75-quality .
docker run --rm --init --network none -v "${PWD}/tests:/app/tests:ro" cplt:p75-quality pnpm typecheck
docker run --rm --init --network none -v "${PWD}/tests:/app/tests:ro" cplt:p75-quality pnpm exec vitest run --reporter=dot
```

Dockerビルド、型チェック、Vitest 14ファイル・57件が通過。Docker実測ランナーもA〜Gが通過。調査した代替案は [レビュー記録](review-results.md) を参照。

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
