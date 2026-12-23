# danbench サーバー負荷試験

Node.js 24.19 と Grafana k6 2.4.0 で動作確認。リポジトリのルートで実行します。アプリを変更したら再ビルドしてください。

[k6 の公式リリース](https://github.com/grafana/k6/releases/tag/v2.4.0)から利用環境に合う実行ファイルを取得し、PATH に追加するか、環境変数 `K6_BIN` に実行ファイルのパスを指定します。
Windows x64 では配布ZIPを `tools/danbench/.bin/` に展開しても実行できます。探索順は `K6_BIN`、同フォルダ内の `k6-v2.4.0-windows-amd64/k6.exe`、PATH の順です。
`pnpm install` で入る `@types/k6` は型定義のみです。

```sh
pnpm build
pnpm danbench server
pnpm danbench server normal --users 100 --duration 60s
pnpm danbench server burst --users 100 --duration 30s
pnpm danbench server reconnect --users 1000 --duration 30s
```

`server` は省略できます。参加者数は1～1000人で、別に登壇者1人を接続します。
時間は整数に s、m、h のいずれかを付け、1秒～24時間で指定します。進行中の処理と最後の受信待ちは指定時間を超えることがあります。

|シナリオ|既定人数|既定時間|動作|
|---|---:|---:|---|
|smoke|5|30秒|少人数で投稿と配信を確認|
|normal|100|10分|交代で毎秒10人を目安に同時投稿|
|burst|100|60秒|全員同時投稿。全応答から1.2秒後に次の回を開始|
|soak|100|3時間|通常投稿を継続|
|stress|1000|2分|通常投稿中に参加者を100人ずつ追加。指定人数が上限|
|entry|100|1回|全員同時入場後に最大10人で投稿|
|reconnect|100|30秒|参加者だけ切断し、同じCookieで再接続後に通常投稿|
|rate-limit|100|1回|同じ参加者から連続投稿し、201の後に429を期待|

通常投稿は20人未満では各回の後に1.2秒待ち、10人未満では全員が投稿します。
stress は指定時間を段階数で等分します。時間が短く最終人数に届かなければ失敗します。
entry と rate-limit は時間指定にかかわらず1回です。

初回入場はOSの接続待ちキューへの集中を避けるため、entry 以外では登壇者を含め最大100接続ずつ進めます。
reconnect は参加者全員の切断完了後、参加者画面と同じく3秒待ってから、既定で最大100人ずつ同じCookieで再接続します。各組の接続完了後に次の組を開始し、全員が戻った後に投稿します。最後の回の処理で指定時間を超えることがあります。
1,000人の同時再接続を試す場合は `--users 1000 --reconnect-batch 1000` を指定します。分割時とは異なる負荷で、OSや負荷生成側の接続制限でも失敗することがあります。失敗した接続は自動再試行しません。
終了コード99は k6 のしきい値違反です。初回入場が未完了の場合、投稿や再接続が0件でも配信性能の評価はできません。

## Linux コンテナでの試験

リポジトリルートから実行します。Docker の `danbench` ステージに本番用のビルドと k6 を同梱します。
ホストに k6 は不要です。アプリまたは試験コードを変更したときは再ビルドしてください。

Windows（PowerShell）

```powershell
docker build --target danbench -t danbench:linux .
$reports = New-Item -ItemType Directory -Force -Path tools/danbench/reports
docker run --rm --init --network none --mount "type=bind,source=$($reports.FullName),target=/app/tools/danbench/reports" danbench:linux burst --users 1000 --duration 30s
```

Linux（シェル）

```sh
docker build --target danbench -t danbench:linux .
mkdir -p tools/danbench/reports
docker run --rm --init --network none --user "$(id -u):$(id -g)" --env HOME=/tmp \
  --mount "type=bind,source=$PWD/tools/danbench/reports,target=/app/tools/danbench/reports" \
  danbench:linux burst --users 1000 --duration 30s
```

負荷生成側とサーバーの両方を同じ Linux コンテナ内で実行します。外部ネットワークやホストのポート転送を通さず、レポートだけをホストに保存します。
Windows ネイティブ実行時の接続拒否と区別するため、比較時はレポートの OS と Node.js バージョンを確認してください。

## 実行環境

Node.js の CLI が本番ビルドをループバックの空きポートで起動し、k6 が HTTP と WebSocket の負荷生成、遅延の統計処理、しきい値判定、ダッシュボードの生成を担当します。
一時SQLite、使い捨て管理者、PIN・Turnstile無効の会場を使い、終了時に子プロセスと一時DBを片付けます。
全員が同じIPから個別の入場Cookieで接続します。外部URLへの負荷送信機能はありません。
サーバーと負荷生成は別プロセスですが、同じPCのリソースを共有します。外部回線やブラウザ描画の遅延は含みません。

同じ投稿が指定の配信先に一度ずつ届いたかを判定するため、k6 の1 VU（仮想ユーザー）内で全接続を非同期に扱います。
参加者数は WebSocket と個別 Cookie の数で表します。k6 の `vus` は1で、`dan_connected` は登壇者と再接続を含む累計接続成功数です。
大量の配信では負荷生成側のイベント処理が遅延に含まれます。stress の増員もこの1 VU内で行います。

## 読み方

既定の `--delivery presenter` は登壇者だけが受信する仕様を検査し、参加者が受信すると unexpectedParticipants に計上して FAIL にします。旧バージョンで全参加者と登壇者への配信を検査する場合は `--delivery all` を指定します。どちらもサーバーの配信先や投稿数を変更しません。

投稿試行数は attempts、HTTP 201 の件数は posted です。接続拒否やタイムアウトは transportErrors、201の本文不正は badResponses、履歴検査の失敗は historyErrors に計上します。これらは試験を続けて最終判定を FAIL にします。dan_post の遅延はHTTP応答があった投稿だけを対象とします。
配信の分母は201を確認できた投稿分です。応答なしの投稿に対応する受信は unconfirmed に分け、欠落・不正受信には含めません。completed は最後まで試験を実行したことを示し、合否とは別です。

`tools/danbench/reports/` に実行ごとのHTMLとJSONを保存します。Git管理対象外です。
通常の `.html` と `.json` は配信照合とサーバー負荷をまとめた danbench 版です。
`.k6.json` は k6 の集計、`.k6.html` は k6 の時系列ダッシュボードです。短時間で標本が少ないとダッシュボードが省略される場合があります。

- dan_connection は入場から接続まで（再接続も含む）、dan_post は投稿開始から応答本文取得までの時間です。http_req_duration は入場と履歴照会も含む k6 の HTTP 処理時間です。
- dan_delivery は指定の配信先、dan_presenter は登壇者のみに絞った投稿開始から受信までの時間です。既定の設定では両者は一致します。単位はmsです。
- HTTP応答より先に配信される場合に備え、一意な投稿本文で対応付け、応答のIDと各接続の受信IDを照合します。受信表は約15秒で集計し、終了時は最長10秒待ちます。
- CPUはサーバーのプロセスCPU時間を経過時間で割った値で、1コアが100%です。RSSは常駐メモリ（MiB）です。約500msごとの標本から平均・P95・最大・最終値を求めます。短いピークは見逃す場合があります。
- PASS は通信・配信の正しさと計測の成立を示します。遅延やリソース使用量の上限判定はありません。
- 接続不足、予期しない切断・HTTPステータス、配信漏れ、重複、ID不一致、履歴件数・ID重複の異常、計測失敗では終了コードが非ゼロになります。limited は期待した429も含みます。
- 起動や管理者ログインに失敗した場合はレポート作成前に停止します。ビルドと端末のエラーを確認してください。
