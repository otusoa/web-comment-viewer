# Collector停止中のベストエフォート回収PoC

2026-12-29、`issue/poc-65`、基準 `8c4653c`。Docker Engine 29.10.2、Node 24.24.0のLinuxコンテナで測定した。Railwayはローカル模擬で、実サービスへのデプロイは行っていない。

## 方式と障害の境界

| 方式 | 確認結果・採用判断 |
|---|---|
| SDK標準 BatchLogRecordProcessor | 最初に検証。既定で待機2,048件、別に送信中最大512件。送信を止めて16 KiB×3,000件を発行したところ、2,560件・本文40 MiBを保持し、440件を破棄。標準キューにバイト上限・レコードごとの経過時間による破棄を設定できない |
| 現行WorkerのExporter再試行 | 送信中のバッチを再試行できる。待機中も含む総量と保持時間を制御する仕組みとしては不足。既存の終了PoCと実装を比較対象にした |
| PoCの有限キュー | バイト数と件数を同時に制限し、送信中も加算。小さい試行単位と短い要求期限で再送を試みる。独立したOTLP/HTTP JSON Workerで検証した。既存の公式Exporter／Protobuf Workerへの組み込みは未実施 |
| Worker永続スプール | Collector停止とアプリ再起動が重なった場合に有効。WAL管理、容量・権限、機密データの残留、削除、終了時ディスク処理が加わる。今回の優先順位では見送り |
| Docker json-file + filelog | Collector停止中もDockerに残ったファイルから再開できる。Composeで優先。ログ削除やアプリ再作成までの時間が回収を制約する |
| Railway標準出力 | Railway自身のログ閲覧用に維持。Collectorのファイル入力やOTLPの自動再送元としては扱わない |

Collectorが**受信する前**は、ComposeではDockerによるログ保持、Railway案では送信元の有限メモリで保護する。Collectorが**受信した後**に下流が停止した場合は、従来どおりCollectorの永続送信キューと再試行が担当する。Composeは既存filelogパイプラインを再利用し、Railway向けの [共通Collector Dockerfile](collector-portable.Dockerfile) からビルドした同じイメージを使う。Composeではfilelog設定と薄いオーバーレイを載せ、Railway向けにはイメージ内蔵のOTLP設定を使う。[既存filelog PoC](collector-separated-results.md)・[Railway対応PoC](collector-railway-results.md)

## 有限キューと観測

[有限キュー](recovery-buffer.mts)は固定32 MiBのFIFO用領域を使い、送信中を含めて2,048件まで保持する。新着超過はブロックせず破棄。保持期限は登録から60秒。1要求は最大32件・512 KiB、通信は最大1.5秒と残存保持時間の小さい方、再試行の指数バックオフは250 msから2秒まで。通信エラーとHTTP 429/502/503/504を再試行し、その他の失敗は要求単位で破棄。OTLP部分成功はレコード単位で特定できない場合にバッチを再送せず、全体を未確認として計上する。キュー上限とV8・Worker・HTTPの作業領域を含むプロセスRSSは別の指標。

終了時は新規受付を止め、1秒で残りの送信を打ち切ってWorkerを終了する。強制終了の完了待ちは計測値に含めた。既存のNitroアプリ、Worker、終了処理には変更を加えていない。

`state()` で現在の件数・バイト、上限、高水位、送信成功、送信試行の失敗レコード延べ数、容量超過・期限切れ・受信拒否・Worker停止による破棄を取得できる。失敗延べ数は再試行のたびに増えるため、欠落件数と足し合わせない。接続状態は最後の送信結果から判定し、ログがない間は疎通監視しない。Workerの予期しない終了は件数を加算し、PoCでは再起動せず転送停止。状態変化は標準エラー、集計はローカル出力を使い、OTLP回線に依存させていない。

## Docker Composeの実測

実アプリの標準出力へPinoの連番ログを追加した。Dockerのローテーション設定はPoC用に2 MB×4ファイル。受信器は連番のユニーク件数と再出現を集計した。

| 条件 | 発生 | ユニーク受信 | 欠落 | 重複 |
|---|---:|---:|---:|---:|
| Collectorを止め、復旧までに2回ローテーション | 10,000 | 10,000 | 0 | 0 |
| Collectorを再起動し、既知の読み取り位置から再開 | 0 | 0 | 0 | 0 |
| 停止中に保持枠を超える量でローテーション | 10,000 | 5,557 | 4,443 | 0 |
| 停止中に旧アプリコンテナを削除・再作成 | 100 | 0 | 100 | 0 |
| 新コンテナで発生後、新しいログディレクトリをマウントして復旧 | 100 | 100 | 0 | 0 |

Collector停止中とコンテナ再作成後に、CP-LTの `/api/health` は200。起動時の対照100件を加えた累計は15,757件で重複0件。読み取り位置を保存したままCollectorを再起動し、既知のオフセット復元ログと受信件数の維持を確認した。再作成後は `POC_LOG_DIR` を取り直す必要がある。旧コンテナを削除する前の待避やログパスの自動追従は未実装。

## Railway相当の実測

模擬受信器を実際に停止してポートを閉じ、開始から30秒または60秒で再びlistenした。各試験で256 Bのペイロードを持つ10,000件を開始直後に発生させた。

| 条件 | 受信ユニーク | 欠落 | 重複 | 内訳 |
|---|---:|---:|---:|---|
| 30秒で復旧 | 2,048 | 7,952 | 0 | 件数上限で7,952件を破棄 |
| 共通イメージのCollectorを約30秒で起動 | 2,048 | 7,952 | 0 | アプリコンテナ内のPoC送信元から本物のOTLP/HTTP Receiverに送信し、Collectorの先の受信器まで到達 |
| 60秒で復旧 | 128 | 9,872 | 0 | 上限7,952件、期限切れ2,016件。アプリで成功確認できたのは32件。期限境界で受信側だけに届いた96件があった |
| Worker異常終了 | 0 | 10,000 | 0 | 異常終了カウンター1、上限7,952件、Worker停止で2,048件を破棄 |
| プロセス強制終了・別PID起動 | 0 | 10,000 | 0 | 旧プロセスの待機2,048件は復元せず。新プロセスの対照1件だけ到着 |
| 受信済みの初回応答を切断 | 1,000 | 0 | 32 | 初回バッチを受信側で記録した後、応答を切断。再試行時に再出現 |

60秒は回収を保証する境界ではない。タイムアウトと受信先での受け付けは原子的に確定しないため、成功応答数と受信側のユニーク数を別に記録した。旧プロセスの再起動でもメモリキューは引き継がれない。Workerの異常を検知しても、正常なHTTP提供は転送の稼働に依存させない。

## 高負荷の実測

各条件1回。入力サイズは合成ペイロード部分。イベントを可能な限り速く投入し、128件ごとにイベントループを明け渡した。障害ケースは投入後最大5秒観測し、1秒の予算で終了した。RSSはWorkerを含む送信元プロセス、Heap・Externalはメインスレッドのサンプル値、CPUは送信元プロセスのユーザー＋システム時間。受信器は別プロセスで、ディスクへの標準出力書き込み負荷はこのベンチに含まない。

| 件数 / 入力 | 応答 | RSS / Heap / External 最大 MiB | CPU ms | 最大件数 / 最大バイト | 成功 | 破棄 | 欠落 | 重複 |
|---|---|---|---:|---|---:|---:|---:|---:|
| 300,000 / 256 B | 正常 | 140.8 / 17.0 / 40.4 | 1,267 | 2,048 / 746,410 | 2,048 | 297,952 | 297,952 | 0 |
| 300,000 / 256 B | 無応答 | 123.8 / 15.9 / 40.4 | 771 | 2,048 / 746,410 | 0 | 300,000 | 300,000 | 0 |
| 300,000 / 256 B | 503 | 139.0 / 16.3 / 40.4 | 692 | 2,048 / 746,410 | 0 | 300,000 | 300,000 | 0 |
| 100,000 / 16 KiB | 正常 | 304.4 / 19.1 / 40.4 | 6,680 | 2,034 / 33,548,796 | 12,512 | 87,488 | 87,488 | 0 |
| 100,000 / 16 KiB | 無応答 | 154.2 / 14.7 / 40.4 | 2,996 | 2,034 / 33,545,652 | 0 | 100,000 | 100,000 | 0 |
| 100,000 / 16 KiB | 503 | 160.0 / 14.7 / 40.4 | 3,441 | 2,034 / 33,545,652 | 0 | 100,000 | 100,000 | 0 |

固定領域方式で論理上限2,048件・33,554,432 Bを超えないことを確認した。正常系でも投入速度が送信能力を超えると大量破棄となる。初期RSSは約65〜66 MiB、最大は304.4 MiB。この試験では、プロセス全体のメモリ増分を32 MiBに収める条件は満たしていない。無応答・503での試作Worker終了は約1,004〜1,008 msで、1秒の打ち切り後に数msのWorker終了処理がかかった。既存Nitroアプリは `docker-shutdown.mts` のA〜Gが通過した。

## 機密情報の再検証

既存ロガーは実際のPino標準出力とCollectorで加工する前のOTLP/protobufを捕捉した。PoCは許可した固定イベント名だけを投影してから標準出力とOTLPに渡した。どちらも同じ合成秘密の組を使い、秘密の値は試験出力に書かない。

| 試験項目 | 現行の標準出力 / OTLP | PoC投影後の標準出力 / OTLP |
|---|---|---|
| ネストしたpassword / token | 両方で検出 | 両方で検出せず |
| 配列内のcookie | 両方で検出 | 両方で検出せず |
| 任意属性内の大文字Authorization | 両方で検出 | 両方で検出せず |
| メッセージ本文の秘密 | 両方で検出 | 両方で検出せず |
| Errorのmessage / stack | 両方で検出せず（`err` の既存シリアライザー） | 両方で検出せず |

PoCの安全な投影は検証用イベントに限定。既存アプリの任意のログ入力にもそのまま適用できる機能としては統合していない。秘密を含み得る自由形式のメッセージを残したまま任意の秘密を確実に除去する方法は確認していない。採用時には業務イベントと許可属性のスキーマを決め、両出力で再試験する。

## 再現コマンド

Windows PowerShell、リポジトリ直下。Docker初期イメージがなければ `docker build -t cplt:collector-poc .` を実行する。

```powershell
pnpm exec tsc -p tools/otel-poc
$repoPath = (Get-Location).Path
docker run --rm --network none --mount "type=bind,source=$repoPath,target=/repo,readonly" -e NODE_PATH=/app/.output/server/node_modules cplt:collector-poc node /repo/tools/otel-poc/recovery-sdk.mts
docker run --rm --network none --mount "type=bind,source=$repoPath,target=/repo,readonly" -e NODE_PATH=/app/.output/server/node_modules cplt:collector-poc node /repo/tools/otel-poc/recovery-redaction.mts
docker run --rm --network none --mount "type=bind,source=$repoPath,target=/repo,readonly" node:24-bookworm-slim node /repo/tools/otel-poc/recovery-restart.mts
docker run --rm --network none --mount "type=bind,source=$repoPath,target=/repo,readonly" node:24-bookworm-slim node /repo/tools/otel-poc/recovery-load.mts 30 10000 256
$env:POC_IMAGE = 'cplt:collector-poc'
node --test tools/otel-poc/docker-shutdown.mts
```

`recovery-load.mts` の第1引数は `30`、`60`、`worker`、`ok`、`timeout`、`503`、`lost`。第2・第3引数で件数とペイロードのバイト数を指定する。

Composeは [既存手順](collector-separated-results.md#再現手順) のCompose引数に `-f tools/otel-poc/recovery-filelog.Docker.compose.yaml` を追加し、隔離プロジェクト名で実行する。`cp-lt` と `backend` を立ち上げてから `POC_LOG_DIR` を実コンテナの `LogPath` から取得する。Collector停止中の投入例は `docker compose @pocCompose exec -T cp-lt sh -c 'node /poc/recovery-filelog-source.mts offline 10000 256 > /proc/1/fd/1'`。受信件数は `backend` コンテナ内の `http://127.0.0.1:4318/` から取得できる。ファイルを保持できない量の試験は別の連番グループ `overflow` と1024 Bを指定する。

共通イメージでのOTLP再開試験は、同じComposeネットワークに `recovery-otlp` という別コンテナを作成し、内蔵のOTLP設定と別のWAL Volumeを使う。`backend` の集計を初期化してから、`cp-lt` コンテナ内で `node /poc/recovery-collector.mts http://recovery-otlp:4318/v1/logs http://backend:4318` を実行し、別端末で約30秒後に `recovery-otlp` を起動する。

## 採用判断

Composeでローテーション範囲内の回収は成立した。Railway案は短い停止では回収できるものの、保持時間・投入量・応答の消失・プロセス寿命に左右される。**本番採用の完了条件は未達**。既存ロガーの機密項目が実際には漏れること、既存公式OTLP Workerと有限キューを組み合わせたNitroでの可用性・終了・RSSを測っていないこと、Railway実環境での確認がないことが残る。次の設計判断では正常時の破棄率とRSSを抑えるためのイベントサイズ・流入制限を先に決め、実環境の接続・負荷・再デプロイを検証する。
