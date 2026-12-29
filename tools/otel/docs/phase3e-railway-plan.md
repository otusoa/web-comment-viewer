# Phase 3-E：Railway mac-stage統合の事前調査と適用計画（未適用）

GitHub `otusoa/web-comment-viewer` の `issue/poc-65` とローカルHEADは `f78139f6f8d30a980e00f5991db90613f04ababa` で一致した。[Outlineの製品化計画・PoC検証記録](https://outline-wiki.pitamai.com/doc/ke-guan-ce-xing-ji-pan-zhi-pin-hua-ji-hua-poc-jian-zheng-ji-lu-twQ9D0DBt9) および [仕様・実装設計](https://outline-wiki.pitamai.com/doc/ke-guan-ce-xing-ji-pan-pinoopentelemetry-shi-yang-shi-zhuang-she-ji-mjkPQpvOrP) と照合した。WikiのCompose統合欄は未コミット時点の記述で、Git上は `dc9f9d3` に収録済み。[Compose検証記録](phase3e-compose-results.md) を参照。

**Railwayへの適用は依頼者の承認後に限る。対象は mac-stage のみ。**

## 適用差分の基準

以下は既存計画に記録された2026-12-30の読み取り時点の状態。適用直前に mac-stage の環境IDを明示して、サービス・変数名・Volume・保留差分・成功デプロイIDを再確認する。

プロジェクト `attractive-prosperity`、環境 `mac-stage`（`asia-southeast1-eqsg3a`、レプリカ1）。

| 項目 | web-comment-viewer | otel-wal-collector-poc |
| --- | --- | --- |
| ソース | GitHub `otusoa/web-comment-viewer` ブランチ `issue/poc-65`（push済み `dc9f9d3` を2026-12-29 09:02Zにデプロイ） | 公式イメージ `otel/opentelemetry-collector-contrib:0.167.0` |
| Volume | `web-comment-viewer-volume-IHdF` 5,000 MB → `/data` | `otel-wal-collector-poc-data` 1,024 MB → `/var/lib/otelcol` |
| Healthcheck | `/api/health` | `/health`（timeout 35s） |
| Restart Policy | 既定 | `NEVER`（PoCのまま） |
| ドメイン | `test-danmakun.ptmi.jp`（:8080） | なし（非公開） |
| 変数 | ADMIN_*・BETTER_AUTH_*・DATABASE_URL・TURNSTILE_* 等。OTLP系なし（OTLP送信はオフ） | `POC_COLLECTOR_CONFIG`（env埋め込みYAML、値は非公開で未読み取り）、空の `PHASE1A_COLLECTOR_CONFIG`、`RAILWAY_RUN_UID`、`PORT`、`GOMEMLIMIT`、Grafana系 |
| Sealed | なし | `GRAFANA_CLOUD_API_KEY`（既存・再利用候補） |

未接続Volume: `otel-phase1c-restart-data`（1,024 MB、Phase 1-C試験のWAL保持分）。両サービスとも保留中のステージ変更0件。

## WAL初期化の方式

- Phase 1-Bでは mac-stage の専用Volumeで root 所有・0755のディレクトリへの非root書込みが `EACCES`。起動時に専用子ディレクトリを `10001:10001`・0700にし、権限を落とすと、Collectorは実効capabilityなしで0600のWALを作成した。同一Volumeでの再デプロイ後にログ9件を欠損・重複なしで再配信した。[Phase 1-Bの結果（Outline）](https://outline-wiki.pitamai.com/doc/ke-guan-ce-xing-ji-pan-zhi-pin-hua-ji-hua-poc-jian-zheng-ji-lu-twQ9D0DBt9)
- 公式 `0.167.0` は `USER 10001:10001`、Entrypointは `/otelcol-contrib`。Dockerで `/bin/sh` が存在しないことを確認した。公式イメージの起動コマンドだけにシェルの処理は置けない。
- Composeのinitサービスは同じ名前付きVolumeを共有する。RailwayのVolumeはサービスに紐づき、build・pre-deploy時にはマウントされない。別サービスへのVolume付け替えによる初期化は起動順と再作成時の運用を増やすため、**既存Collectorサービス1つで、Volumeマウント後に初期化し、同一プロセスを降格して起動する**。[RailwayのVolume仕様](https://docs.railway.com/volumes) · [Volumeの制約](https://docs.railway.com/volumes/reference)
- [専用Dockerfile](../collector-railway.Dockerfile) は公式Contrib `0.167.0` のバイナリをコピーする。AlpineのシェルとCAバンドルを使い、権限降格用に `setpriv` を追加する。[起動スクリプト](../collector-railway-entrypoint.sh) はVolumeの設定値と実マウントを確認し、WAL子ディレクトリだけを `10001:10001`・0700にする。異なるWALパスとシンボリックリンクは拒否する。既存WALファイルはCollectorがそのまま開く。
- `RAILWAY_RUN_UID=0` は起動時の初期化に使う。スクリプトと `setpriv` は `exec` でCollectorに置き換わる。CollectorはPID 1としてSIGTERM・SIGINTを直接受け取る。RailwayのStart CommandをクリアしてイメージのEntrypointを使用する。[RailwayのStart Command仕様](https://docs.railway.com/deployments/start-command)

### Dockerでの最終レビュー

Docker 29.10.2の `linux/amd64` で配布候補をビルドし、Phase 1-D YAMLと試験用資格情報、[既存の模擬下流](../validation/phase3e-mock-downstream.mjs) で検証した。

| 条件 | 実測 |
| --- | --- |
| 新規Volume、既存のroot所有0755 WALディレクトリ | `/health` 成功。PID 1は `otelcol-contrib`。UID/GIDはいずれも10001、補助グループなし、`CapEff`・`CapBnd` は0、`NoNewPrivs` は1。ディレクトリ0700、WALファイル0600、ともに所有者 `10001:10001` |
| SIGTERM、下流503で1件滞留 | 受信200、下流503を観測後に停止。`Shutdown complete` と終了コード0を確認（停止検出581 ms）。同一Volumeでコンテナを再作成すると、同一inodeのWALから合成バッチが再投入なしで1回到達 |
| SIGINT、下流503で1件滞留 | 同じ手順で `Shutdown complete` と終了コード0を確認（停止検出629 ms）。同一WALから合成バッチが再投入なしで1回到達 |
| 起動失敗 | 未マウントは終了コード1、設定変数欠落は終了コード2。WALファイルをroot所有・0600にするとCollectorが `permission denied` で終了コード1。既存ファイルの再帰的な権限修正や作り直しは行わない |

停止検出時間にはローカルのポーリング時間を含む。少量データでの結果であり、Railwayでの終了時間やWAL満杯時の所要時間の上限は未測定。

## ビルド・配布

GitソースからRailwayのDockerfileを直接指定する場合は、ルートディレクトリをリポジトリルート、Dockerfile Pathを `tools/otel/collector-railway.Dockerfile` にする。Dockerfileが参照する起動スクリプトのパスはリポジトリルート基準。以下は、ローカルで検証したイメージをレジストリ経由で配布し、digestで指定する手順。

リポジトリのルートで実行する。DockerfileはContribとAlpineのベースをdigest、`setpriv` をパッケージ版で固定する。パッケージリポジトリの保持期間に依存するため、長期の再取得と同一バイトの再ビルドは保証せず、**試験したイメージそのものを配布して公開後のdigestで固定する**。

```powershell
docker buildx build --platform linux/amd64 --load -f tools/otel/collector-railway.Dockerfile -t cplt:collector-0.167.0-phase3e.1 .
docker run --rm --entrypoint /otelcol-contrib cplt:collector-0.167.0-phase3e.1 --version
```

配布先と公開範囲を確認した後、権限のある担当者が下記を実行する。ここでは `ghcr.io/otusoa/cplt-collector` を配布先の例とする。Registryの認証は対話または既存の資格情報管理に委ねる。

```powershell
$collectorImage = 'ghcr.io/otusoa/cplt-collector'
$collectorTag = "${collectorImage}:0.167.0-phase3e.1"
docker tag cplt:collector-0.167.0-phase3e.1 $collectorTag
docker push $collectorTag
docker buildx imagetools inspect $collectorTag
```

レジストリが返すトップレベルの `Digest` と `linux/amd64` の有無を確認し、`docker pull --platform linux/amd64 ghcr.io/otusoa/cplt-collector@sha256:<公開後のdigest>` で取得確認する。RailwayのSourceには同じ `@sha256:…` を指定する。タグは識別用に残し、変更時は新しいタグとdigestを発行する。非公開GHCRを使う場合はRailway Proと読み取り用Registry資格情報が必要。今回の配布準備はローカルビルドまでで、レジストリへの公開・取得は未実施。[Dockerのイメージ配布](https://docs.docker.com/docker-hub/repos/manage/hub-images/push/) · [Railwayのdigest指定](https://station.railway.com/questions/deployment-termination-guarantees-and-su-8bf5f8f4) · [RailwayのPrivate Registries](https://docs.railway.com/builds/private-registries)

## Collector設定とGrafana認証

- `PHASE1D_CONFIG` は [collector-phase1d.yaml](../collector-phase1d.yaml) の本文をそのまま複数行のサービス変数に入れ、`${env:...}` を文字どおり保存する。起動時にCollectorが `env:` プロバイダーで読み込む。実値は別変数で注入し、ファイル指定の `*_FILE` は設定しない。ローカルで公式イメージに `--user 10001:10001`、ダミー値と同じYAMLを渡して `validate --config=env:PHASE1D_CONFIG` が終了コード0。ラッパーでの起動も確認済み。[Phase 1-Dの設定・試験記録](collector-phase1d.md) · [Railwayの複数行変数](https://docs.railway.com/variables)
- `POC_COLLECTOR_CONFIG` と `PHASE1D_CONFIG` は独立した起動プロファイル。切替はEntrypointが選ぶ1つの設定で行い、PoC値の開示や比較を必要としない。履歴上の参照元は [再編前のGit履歴](https://github.com/otusoa/web-comment-viewer/tree/005020f1815f9319e83ef13173075b375aa6f592/tools) にある `grafana-logs-poc.yaml`。現行Railway変数との同一性は未確認。PoCへの復旧用に `POC_COLLECTOR_CONFIG` と `PHASE1A_COLLECTOR_CONFIG` を切替時に保持する。
- Grafana側は対象Stackに限定した Cloud Access Policy Token の **`logs:write` のみ**。CollectorのBasic認証はCloud PortalのOTLP接続情報にあるinstance IDとトークンを使う。送信先はStackのHTTPS OTLPベースURL（例 `https://<gateway>/otlp`）。Collectorが `/v1/logs` を付加する。Exploreの閲覧権限は操作者側に用意する。[Grafana Cloud Access Policies](https://grafana.com/docs/grafana-cloud/platform/security-and-account-management/security-and-access/authentication-and-permissions/access-policies/) · [Collectorでのログ送信](https://grafana.com/docs/grafana-cloud/send-data/logs/collect-logs-with-otel/)
- 既存Sealed `GRAFANA_CLOUD_API_KEY` の再利用条件は、管理者が発行記録から対象Stack、`logs:write` 限定、有効期限と利用制約を確認できること。Phase 3-Cの到達実績から現行トークンの権限は判定できない。Sealedの値を取得して照合しない。
- 確認できなければ、管理者が Cloud Portal の Access Policies で対象StackをRealmに指定し、`logs:write` を選び、mac-stage用の名前と期限を付けてトークンを発行する。表示された値は承認後にRailway CollectorのSealedへ直接入力する。旧値を再入力できる保証がなければ、旧Sealedを保持して新値を別名 `CPLT_PHASE1D_GRAFANA_TOKEN` で追加し、Phase 1-Dラッパー内でのみ `GRAFANA_CLOUD_API_KEY` にマッピングする。PoC起動時は旧変数をそのまま使える。旧トークンの失効は新経路の到達・復旧確認後に別途判断する。[Grafanaトークン管理](https://grafana.com/docs/grafana-cloud/platform/security-and-account-management/security-and-access/authentication-and-permissions/access-policies/manage-cloud-data-source-credentials/) · [Sealed Variables](https://docs.railway.com/variables)

## 承認後に適用する差分

| 対象 | 設定 |
| --- | --- |
| Collectorサービス | `otel-wal-collector-poc` を継続使用。公式イメージ直指定から権限降格ラッパー入りの専用イメージへ切替。旧Start Commandを削除し、既定Entrypointで起動。レプリカ1、同じリージョン、`RAILWAY_RUN_UID=0` で初期化し、Collector本体は `10001:10001` |
| Collector監視・停止 | `PORT=13133`、`/health`、timeout 35秒、`GOMEMLIMIT=192MiB`、`ON_FAILURE`・最大2回。内部メトリクス `:8888/metrics`。SIGTERM後の終了猶予として `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=30` をCollectorだけに設定する案。既定0秒のため、適用後に同一Volumeで実際の停止・再送を確認する |
| Collectorネットワーク | 同じ mac-stage のPrivate DNSを使用。OTLPは `[::]:4318` のHTTP・Basic認証。公開ドメイン・TCP Proxyを追加しない |
| Collector WAL | 新規専用Volume `otel-collector-wal` 1,024 MBを `/var/lib/otelcol` にマウント。旧PoC Volumeは取り外して保持。Phase 1-C残置Volumeは操作対象外。キュー64 MiB、初期時点の空き128 MiB以上を確認 |
| Collector変数 | `PHASE1D_CONFIG` を追加。Grafana instance IDとHTTPS OTLPベースURLを確認して設定。アプリ専用bcrypt htpasswdを `CPLT_OTLP_HTPASSWD` としてSealed追加。Grafanaトークンは前節の条件で選択 |
| アプリ変数 | `OTEL_LOGS_EXPORTER=otlp`、`OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=http://otel-wal-collector-poc.railway.internal:4318/v1/logs`、Sealed `OTEL_EXPORTER_OTLP_LOGS_HEADERS` を追加。ヘッダー形式は `authorization=Basic%20<URLエンコード済みBase64(user:password)>`。Collector受信用の組を使用し、共通ヘッダーやSecretファイル設定との競合を確認 |

[Private Networking](https://docs.railway.com/networking/private-networking) · [Restart Policy](https://docs.railway.com/deployments/restart-policy) · [停止猶予の変数](https://docs.railway.com/variables/reference)

## デプロイ・検証

1. 承認後、両サービスの成功デプロイID、イメージ、Start Command、Volume ID・マウント、再起動設定、変数名と復旧可能性を確認する。Secret値は記録しない。アプリの再デプロイでHTTP・WebSocketが切断され、メモリ上のコメントや登壇枠に影響し得るため、利用中の会場がない時間帯を確保する。Collectorイメージの配布・実Entrypointのローカル試験を先に済ませる。
2. mac-stageのCollectorに限り変更をまとめて適用し、新規Volumeをマウントした起動で初期化する。アプリのOTLPはまだオフ。Collectorの `SUCCESS`、Private DNS経由の `/health` 200、Volumeの空き、PID 1のUID/GIDとcapability、WAL所有者とモードを確認する。認証情報を含む環境ダンプは行わない。
3. 同じ環境の試験実行元から `/v1/logs` に合成OTLPを送る。未認証・誤認証は401、正認証は200・部分拒否0件を確認する。[既存合成ログ生成器](../validation/grafana-logs-gen.mjs) のペイロードを再利用し、正認証はテスト専用の資格情報をSealed経由でランタイム注入できる送信処理で試す。既存生成器は現状Authorizationを付けない。Grafana ExploreのLokiで `{service_name="cp-lt-grafana-poc"} |= "run=<試験ID>"` を検索し、連番、件数、観測時刻を記録する。
4. アプリのOTLP変数3つだけを適用して再デプロイする。`/api/health`、参加・投稿・登壇側の実WebSocket、Pino標準出力を確認する。Grafana Exploreで `{service_name="cp-lt"} | json | event="nitro.start"` をデプロイ時刻・バージョンで絞り、実操作で発生したログも確認する。SDKの `exporterSucceeded`、Collector HTTP 200、Railwayの成功表示はGrafana到達の代用にしない。
5. Collector再起動・同一VolumeでのWAL継続を mac-stage で確認する。中断中にHTTP・WebSocket・標準出力が継続すること、保持期限内の試験ログが復帰後に届くことを確認する。WAL再送を検証する場合は、下流503の制御試験で同じVolume・ストレージパス・Exporter IDを維持し、再送前後の連番を照合する。実Grafanaへの疎通確認とは別に記録する。キュー使用率、投入失敗、送信失敗、ディスク使用量、再起動履歴を確認する。終了コード137の通知・アプリ実終了猶予は別途検証状態を記録する。

## ロールバック

1. アプリの追加OTLP変数3つを削除して再デプロイし、HTTP・WebSocket・Pino標準出力を確認する。アプリの再デプロイには接続中断があり得る。Collectorは切り離したままWAL排出状況を確認できる。
2. Collectorも戻す場合は、旧イメージ・PoC Start Command・従来のUID設定・`NEVER`・旧変数の組を再適用する。旧PoC Volumeを `/var/lib/otelcol` に戻し、製品WAL Volumeは取り外して保持する。旧成功デプロイのRollbackはイメージ・変数の復旧に使えるが、Volumeとサービス設定の接続状態は別途照合する。旧Volumeまたは旧資格情報を復元できる見込みがない場合はCollectorの切替前に止める。
3. 旧PoCの稼働・ヘルスとアプリのOTLP無効を確認し、対象デプロイIDとVolumeの保持先を記録する。復旧時に保持したログの再配信は同じWALパスとExporter IDで扱う。[RailwayのRollbackとRedeploy](https://docs.railway.com/deployments/deployment-actions)

## 完了条件と残作業

- 今回は、初期化の方式選定、ローカルでのUID/GID・WAL・ヘルス確認、Phase 1-D YAMLの検証、変更差分と復旧手順の確定まで。
- 適用前に依頼者の承認、Grafana管理者による既存トークンの適格性確認または新規発行、適用時間帯の確保が必要。配布先レジストリと公開範囲を確定し、配布後のdigestでのPullを確認する。承認後にmac-stageの現状再照会と適用を行う。
- Railway統合の完了は、mac-stageでCollectorが非公開かつ非rootで起動し、WAL・再起動設定・認証が合格し、アプリ実ログのGrafana到達とHTTP・WebSocket・標準出力の継続を観測できた時点。実機で未確認の項目は未検証として記録する。
- GHCR公開イメージのPullからの既定手順、Composeの下流503と `docker compose down` 後の保持、常設通知、Phase 1-Cの終了コード137の状態・通知、Phase 1-Dで後回しにした容量・ディスク・複合障害試験は既存の未検証事項として追跡する。
