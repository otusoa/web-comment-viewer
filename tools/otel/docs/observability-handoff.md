# CP-LT Observability ローカル引き継ぎ

OpenCodeでこの作業を再開するときは、最初に [AGENTS.md](../../../AGENTS.md) とこのページを読む。開発状況と設計判断は [可観測性基盤｜製品化計画・PoC検証記録](https://outline-wiki.pitamai.com/doc/ke-guan-ce-xing-ji-pan-zhi-pin-hua-ji-hua-poc-jian-zheng-ji-lu-twQ9D0DBt9) と照合する。コードと試験は現行ブランチを確認してから扱う。

## ローカル運用の再開地点

- Docker Composeを第一の運用環境とする。製品Composeは `tools/otel/Dockerfile` からCollectorをビルドし、WALの初期化と設定ファイルの配置をイメージに含める。既存のPhase 1-D設定、Exporter ID、WALパスを使用する。
- Collectorなし・あり、受信認証、模擬下流503、Volumeを保持した再作成後の再送は [Compose検証記録](phase3e-compose-results.md) を参照。
- 検証用Grafana Cloud Stackには、数字のOTLP Instance IDを指定した再試行で3件の送信成功を確認し、利用者提供のGrafana Explore画面で同じ3件の表示も確認した。公開GHCRイメージを使う運用では、OTLP対応のタグで同じ手順を確認する。現時点のソースはComposeからローカルビルドできる。[ローカル運用手順](../README.md)
- Railwayの計画と既存のPoC結果は履歴として参照する。

## 2026-12-29時点の引き継ぎ記録

- 2026-12-29、Phase 3-Eの優先度1（ローカルDocker Compose統合）を実装・検証し、コミット `dc9f9d3` としてpush済み。内容は [Phase 3-Eの検証記録](phase3e-compose-results.md) を参照。
- 製品 `compose.yaml` に任意の `otel` プロファイルとしてCollector（Phase 1-D設定の再利用）とWAL初期化コンテナを追加した。既定のCollectorなし導入は変わらない。Collectorなし・あり・誤認証・停止復帰をローカルDockerで実測検証済み。
- Railway `mac-stage` 向けの [Phase 3-E適用計画](phase3e-railway-plan.md) を、GitHub `issue/poc-65` の `f78139f` とOutlineのPhase 1-B・1-D記録に照合して更新した。公式 Contrib 0.167.0には `/bin/sh` がないため、同じCollectorサービスに初期化ラッパーを持たせる。新規VolumeのWAL子ディレクトリだけを10001:10001・0700にしてから権限を落とす。
- [Dockerfile](../collector-railway.Dockerfile) と [起動スクリプト](../collector-railway-entrypoint.sh) を追加し、固定したContrib 0.167.0とAlpineからローカルで `linux/amd64` ビルドを確認した。下流503で滞留させた合成ログは、SIGTERM・SIGINTそれぞれで終了コード0とgraceful shutdownを確認後、同じVolumeに再接続したCollectorから再送された。`POC_COLLECTOR_CONFIG` は復旧用に保持する。Grafana既存Sealedのトークンスコープと対象Stackは要確認。
- 配布準備はローカルビルドまで。配布先・公開範囲を決め、公開後のdigestでPullを確認する。依頼者の承認後にmac-stageの現状再照会と段階適用を行う。Collectorの終了猶予は30秒案。mac-stageでの権限・停止猶予・WAL再送、アプリ実ログのGrafana到達、HTTP・WebSocket・標準出力の継続は未検証。
- 次のロードマップ項目は **Phase 4のSecurity-aware Logging設計**。認証、認可、セッション、運用操作、レート制限、Origin検証、WebSocket、インフラの各イベントについて、イベント名・Severity・許可属性・記録条件・機密情報の扱いを定義する。新しい実装フェーズは依頼範囲を確認して着手する。
- Collectorから独立したPino標準出力、Allowlist投影、任意のOTLP、キュー上限、Nitro標準ライフサイクルを維持する。Phase 4では既存イベントと呼び出し箇所を先に棚卸しする。
- Railway `mac-stage` は引き継ぎ時の読み取り照会で `web-comment-viewer` と `otel-wal-collector-poc` が `SUCCESS`、保留変更なし。Phase 1-C試験Volume `otel-phase1c-restart-data` は未接続のまま保持されている。Collector設定や本番環境を変更する場合は、個別の依頼と承認を確認する。

## Phase 4の監査ログ設計

### 決定事項

- `requestId` を採用する。信頼できる既存のリクエストID機構があれば再利用する。現行ツリーには該当する生成・伝播処理が見つからなかったため、実装案は Nitro の `request` フックでサーバー側が UUID を一度生成し、H3 の `event.context.requestId` から取得する方式とする。クライアント提供のヘッダーや本文の値は採用しない。
- 同一リクエストに直接対応する関連イベントで ID を共有し、イベント単位の Allowlist で許可する。WebSocket は握手時の拒否や握手結果に限り、同じリクエストの ID を取得できる場合に使う。接続確立後のメッセージ・切断、定期処理、起動・終了、複数リクエストにまたがる集計には付けない。
- `category` は追加しない。`auth.*`、`origin.*`、`ws.*` など既存方針の `event` 名の名前空間を Grafana での検索・集計に使う。`operation` は同じイベント内の操作、`reason` は判定理由、`actorId` は実行者、`targetUserId` は対象者、`instanceId` はプロセス起動単位の識別に使う。`requestId` はイベント間の照合に使い、Loki のインデックスラベルにはしない。
- 実行者は Better Auth の認証済み `user.id` と `actorRole` で記録する。現行の管理者IDは `admin`、新規運営者IDは UUID。`targetUserId` は対象アカウントが確定した他ユーザー向け管理操作に限定する。未認証の認証失敗と共同ホストには Better Auth の `actorId` を付けない。メールアドレス、ユーザー名、パスワード、Cookie、PIN、認証ヘッダー、セッションIDやトークンは出力から除外する。
- Pino 標準出力と OTLP で同じ Allowlist 投影を使う。閲覧権限と保持は Grafana Cloud・Railway 側の設定に従い、ローカルのローテーションは Docker Logging Driver に委ねる。実設定の確認は導入環境が担う。有限キュー、Collector 障害、配送失敗による欠落があるため、用途は運用・セキュリティ調査とし、完全性を保証する法的監査証跡としては扱わない。

### 読み取り操作の監査範囲（決定済み）

- PIN・認証情報の表示、他ユーザーのセッション一覧・詳細、招待・再設定情報の参照や管理、監査ログの閲覧、その他の機密情報や他ユーザー情報にアクセスする管理操作を対象とする。通常の画面表示、定期取得・ポーリング、一般設定の閲覧、通常のAPI照会は記録しない。通常の一覧と機密情報が同じ応答に含まれる場合は機密情報を返した読み取りとして扱う。
- 既存の認可を通過し、取得結果と応答内容が確定した地点で一度だけ記録する。招待・再設定の発行や取消は変更操作として扱う。既存の Pino・OpenTelemetry Logs とイベント単位の Allowlist を使い、`event`、`actorId`、`actorRole`、`operation`、対象確定時の `targetUserId`、HTTPリクエストに紐づく `requestId` を必要なイベントだけで許可する。PIN、認証情報、トークン、Cookie、セッションID、表示内容は除外する。
- 監査ログの閲覧は保存先側の監査機能で記録する。閲覧イベントの取得可否は環境ごとに導入時に確認する。アプリ側に閲覧画面や追加の記録経路は設けない。

### 拒否ログの集約（決定済み）

- ログイン拒否、重要な権限拒否、レート制限、Origin拒否、WebSocket接続拒否など、外部から反復発生させられる拒否を対象とする。正常な操作、重要な管理操作の成功・失敗確定ログ、内部処理の障害、Collector・OTLPの診断ログは集約対象外とする。
- 集約キーは `event`・`operation`・`reason`・`transport`。サーバー側で確定した固定値・列挙値だけを使う。IP、User-Agent、生Origin、`actorId`、`requestId`、Session IDなどの個別識別情報をキーに使わない。
- 同じ分類の初回拒否を即時記録し、その時点から初期60秒の時間枠を開始する。2回目以降はメモリで数え、枠の終了後に抑制件数があれば集約ログを出す。抑制件数には最初の1件を含めない。プロセス内の有限メモリで管理し、分類別バケットの上限は64とする。上限を超えた分類は固定の `overflow` バケットでまとめる。
- 集約は既存レート制限が下した判定の後に行い、ログ出力量だけを制御する。初回ログと集約ログは既存のPino・OTLP共通のイベント単位Allowlistを通す。複数リクエストの集約ログには `requestId` や `actorId` を付けない。集約の失敗はアプリケーションに波及させず、件数はベストエフォートとし、再起動で失われ得る。

### WebSocketログ（決定済み）

- 接続確定時は既存の `ws.accepted` を再利用し、管理者・運営者・共同ホスト・登壇者を INFO で記録する。権限を伴う接続の正常切断は既存の `ws.closed` を DEBUG で記録する。一般参加者・公開チャンネルの通常接続と通常切断は記録しない。通常の再接続、Ping/Pong、通常メッセージの送受信、状態確認も記録対象外とする。WebSocketペイロード、復帰トークン、Peer IDは属性や本文に含めない。
- 接続拒否は WARN とし、決定済みの60秒集約を適用する。Origin不一致・欠落は `origin.rejected`、その他の接続拒否は `ws.connection.rejected` とし、同じ拒否は原因を確定した一箇所で記録する。接続確立後の権限失効は WARN で、接続拒否の集約とは別に記録する。共同ホストの期限切れでは既存の `cohost.expired` を WARN に変更して再利用する。`ws.force_closed`、`ws.terminate_failed`、`ws.notice_failed` は現行の WARN を維持する。
- 現行の `attach` と `detach` は全チャンネルで INFO を出す。実装時はこの呼び出しを絞り、新規ログと二重に出さない。管理系は `upgrade` と `open` の権限確認を経て接続Mapに登録された時点、登壇者は `player.join` で `claimSlot` が成功して登録された時点を接続確定とする。握手中の権限喪失や初回参加のタイムアウトは接続拒否として扱う。登壇枠の復帰を通常再接続と判定する際は枠の判定結果を使い、復帰トークンをログへ渡さない。他チャンネルで再接続を識別できる既存の信号は実装時に確認する。
- 現行の `detach` の `normal` は登壇枠の後処理にも使われ、サーバー起因の切断でも真になり得る。正常切断かどうかは、この値だけで決めず、切断を起こした処理で判定する。期限切れ、再検証、明示的なセッション失効、共同ホスト失効、発表場の終了・再認証で、登録済みの接続が権限を失った場合は原因側で記録する。通常の登壇枠の置き換えやサーバー終了を権限失効として扱わない。後続の `close`・`error` では同じ理由を再記録しない。既存の認可判定、終了コード、切断処理は維持する。

### Better Auth認証ログの記録責任（設計決定）

Better Auth 1.7.32の `logger.log` は既知の固定メッセージを固定reasonへ変換する入口とする。生message・args・例外・スタックは破棄する。共有LoggerへH3コンテキストを結び付けるためのAsyncLocalStorageや独自共有状態は導入しない。Logger由来の記録にはactorId・requestIdを付けない。全処理を例外境界内に置き、ログ変換・集約・出力の失敗を認証処理へ波及させない。

| 事象 | 記録責任・取得地点 | 重複防止 |
| --- | --- | --- |
| ログイン成功 | Better Auth 1.7.32のusernameログインafter Hookでreturnedが成功結果であり、newSession.user.idと確認済みロールを取得できる場合にCP-LTがINFOを記録 | 意味は認証処理によるセッション発行成功。HTTP応答のクライアントへの配送成功は保証しない。内部Loggerや別のセッション発行イベントで二重記録しない |
| 内部ログに現れる認証拒否 | Loggerの既知固定文から固定reasonを生成し、既決定のDEBUGと60秒集約へ渡す | 認証ルートで同じ資格情報拒否を再記録しない |
| 内部ログに現れない認証拒否 | 安定した結果コードなどでLogger記録対象と排他的に判別できる場合だけ、認証結果の確定地点で補完 | HTTP401だけでは内部記録済みか判別できないため一律補完しない。判別できない経路は未検証として残す |
| Origin・受付票・Turnstile・429による拒否 | 各判定の既存の所有箇所で記録 | Better Authの結果ログへ再分類しない |
| ログアウト | ログアウト前に確定した認証コンテキストを使い、処理後に既存DBで対象セッションの不在を確認できた場合のみCP-LTが成功を記録 | DB照会失敗は成功扱いしない。Session IDは照会専用で出力しない。並行処理による削除との区別は保証しない |
| 明示的なセッション失効 | CP-LTの既存DB操作・管理操作の結果確定地点。実行者・scope・必要時の対象ユーザーを記録 | 全体失効に伴う個々の削除hookを別の操作監査として記録しない |
| 重要管理操作・権限拒否 | 既存の操作処理・認可判定で記録 | DB層とルートの両方から同じ結果を記録しない |
| 認証基盤障害 | 既知の内部Loggerメッセージが表す障害は安全な固定reasonへ変換 | ルートで同じ例外を再出力しない。内部Loggerに現れない障害と判別可能な経路だけCP-LTで補完 |

実行者は既存の認証コンテキストを再利用し、管理者固定ID `admin` と運営者UUIDを扱う。共同ホストはBetter AuthのユーザーIDと混同しない。既存Pino・projectLog・イベント単位AllowlistとSeverity・集約方針を維持する。

設計決定として、ログイン成功は上記after Hook、ログアウト成功は処理後のDB不在確認を使用する。実行者は既存のactorId・actorRoleを再利用し、管理者固定ID `admin` と運営者UUIDを許可する。内部Loggerの既知固定メッセージを固定reasonに変換し、生message・args・例外・スタックは転送しない。CP-LTは内部ログがないと確認できた拒否のみ補完し、判別不能な拒否・障害を一律補完しない。重複防止の共有状態や複雑なリクエスト伝播は新設しない。記録漏れは設計上の制約として受け入れる。共通projectLog・イベント単位Allowlist・拒否の60秒集約を維持し、ログ処理の例外を認証処理から分離する。

上記3項目の方式は決定済み。after Hookの取得条件、DB不在確認と並行処理・照会失敗、Logger例外分離は実装時の検証事項として残す。内部ログのない拒否・障害の排他判定が困難な経路では網羅性を保証しない。内部ログの契約と後続Hookの影響はBetter Authやプラグイン更新時に再確認する。

### 未決定・未検証事項

- 集約の64バケット・出力属性とWebSocketイベント・理由コードは下記照合結果で確定。overflow表現と固定operation一覧を残す。Better Authの取得地点とログアウト確認方式は決定済みで、実行検証を残す。通常の再接続の識別と切断原因の判定は実装時に検証する。保存先側で取得できるログ閲覧イベントは環境ごとに未確認。
- 現行の Nitro `request` フックは DB・認証・Origin・発表場の情報をリクエストコンテキストに設定している。IDの生成と伝播は未実装。HTTP の早期拒否と WebSocket Upgrade でフックが実行され、イベント側から同じコンテキストを参照できるかは実装時に確認する。

### 拒否集約の確定属性とWebSocket経路の照合

集約ログは元イベント名とSeverityを維持し、`aggregated: true`、初回を除く抑制件数の`count`、`windowSeconds: 60`を付ける。分類別バケット上限は64で確定し、超過分は固定overflowバケットへ集約する。初回即時記録と既存キー（event・operation・reason・transport）は維持する。状態はプロセスメモリだけに保持し、再起動で未出力件数が失われ得る。成功、重要管理操作の確定結果、内部障害は集約しない。集約ログには個別のactorId・targetUserId・requestIdを付けない。

Overflowの方式・初回判定単位・属性は末尾「Overflowと固定operation（確定）」で確定する。

| イベント・Severity | 理由コード | 実在経路・記録責任 |
| --- | --- | --- |
| origin.rejected・WARN | missing / untrusted | upgradeのOrigin検証。ws.connection.rejectedを重ねない |
| ws.connection.rejected・WARN | unauthenticated | upgradeで有効な管理・共同ホスト・入場権限が得られない。期限切れとの区別は現状できない |
| ws.connection.rejected・WARN | unauthorized | 管理セッションと共同ホストの同時存在による409、openや初回joinでの権限再検証失敗 |
| ws.connection.rejected・WARN | invalid_credential | claimSlotで復帰資格が無効、期限切れ、または退室済みトークン |
| ws.connection.rejected・WARN | slot_unavailable | claimSlotで既存登壇枠がある新規参加を4001で拒否 |
| ws.connection.rejected・WARN | join_timeout | player.joinを5秒以内に受信しない |
| ws.connection.rejected・WARN | invalid_message | 登壇者メッセージのJSON解析・スキーマ検証失敗。参加済み接続にも適用されるプロトコル違反として扱う |
| ws.authorization.revoked・WARN | session_revoked | 明示的なdisconnectSessions。呼び出し元で既知の失効原因を渡せる場合 |
| ws.authorization.revoked・WARN | venue_permission_revoked | revokeVenueSocketsの開催終了・PIN更新等による入場権限失効 |
| ws.authorization.revoked・WARN | authorization_changed | 原因を細分化できないcheckExpiryの再検証失敗、共同ホスト設定変更・ログアウトによる失効 |
| cohost.expired・WARN | cohost_expired | 実際の期限到達を確認できた共同ホスト接続。ws.authorization.revokedを二重記録しない |

接続拒否のsession_expiredは、現在の有効性チェックが期限切れと他の失効を区別しないため採用しない。権限失効のuser_suspendedも、停止・削除・一括失効が同じdisconnectSessionsへ合流するため初期案から外し、明示的失効はsession_revokedに統合する。cohost_expiredは既存cohost.expiredに限定する。現在のexpireは自然失効以外からも呼ばれるため、関数名だけで期限切れと推定しない。期限延長確認の例外も失効へ合流するので原因未確定時はauthorization_changedとし、停止等を推測しない。

拒否は原因を確定するupgrade・open・join・claimSlotの一箇所で記録し、WARNと60秒集約を適用する。claimSlotは現在結果なしで複数理由を返すため、実装時には固定結果コードで呼び出し元へ理由を渡す案とし、トークンをログへ渡さない。接続中の失効は接続Mapから削除する前の原因側で一度記録し、後続detach・close・errorで再記録しない。失効による切断には正常切断のws.closedを追加しない。管理操作の監査結果と接続への影響は別事象として扱う。ws.force_closed・ws.terminate_failed・ws.notice_failedは各失敗事象の既存記録を維持する。

イベント別Allowlistとoperationの省略条件は末尾「Overflowと固定operation（確定）」を適用する。拒否の通常集約にはaggregated・count・windowSeconds、Overflow集約にはさらにoverflowを許可する。requestIdは握手HTTPに確実に紐づく初回記録のみ。失効ログには拒否集約を適用せず、ペイロード・復帰トークン・Peer ID・Session IDは全経路で除外する。

Overflowと固定operationは末尾の確定仕様を適用する。再接続識別やrequestId伝播等は実行検証事項として残す。

### Overflowと固定operation（確定）

通常64バケットとは別に、登録済みの集約対象event・Severityの組だけを持つ固定サイズOverflow領域を設ける。未知event・未許可Severityは登録せず、分類キーの文字列や入力オブジェクトをOverflowに蓄積しない。通常枠の空きがない新規分類を振り分け、Overflowのevent・Severity単位で時間枠を開始して初回を即時記録する。この単位に合流する別operation・reason・transportも2件目以降として数え、各元分類の既出集合を追加保持しない。

60秒後の集約ログは元event・Severityと `aggregated: true`、`overflow: true`、初回を除く`count`、`windowSeconds: 60`のみを分類・集計属性として持つ。混在するoperation・reason・transportやchannel、actorId・targetUserId・requestIdは出さない。元分類を判別できる初回即時ログには通常の許可属性を使用する。Overflowの上限は起動時に固定した許可event・Severity組数とし、実行時の新規追加を禁止する。通常枠と同じプロセスメモリのみのベストエフォートで、再起動時の未出力件数は失われ得る。

枠切り替えは単一プロセス内で同期的に期限判定・旧カウンターの切り離し・状態初期化を行い、その後に旧枠の出力を試みる。カウンター操作の途中でawaitしない。タイマーと到着処理は同じ期限・世代を確認し、旧タイマーが新枠を消去しない。新枠最初の拒否を即時記録する。出力・集約の例外は境界内で捕捉し認証やAPI処理へ波及させない。未知eventでの領域増殖防止と時間枠境界は実装時の検証項目。

| 採用operation | 実在する操作・適用範囲 |
| --- | --- |
| login / logout | Better Auth認証結果・対応する拒否 |
| session.revoke / session.revoke_all / session.revoke_others | sessionsの単一失効、operatorsのsessions、accountのothers。scopeでも範囲を確認 |
| operator.create / operator.suspend / operator.restore / operator.delete | 招待リンクによる登録、ban、restore、delete。作成成功はリンク利用時で招待発行時には使わない |
| invitation.issue / invitation.revoke | operatorsのinvite / revoke |
| password_reset.issue / password_reset.revoke | operatorsのreset / cancel |
| venue.update / venue.pin.view / venue.pin.regenerate | 設定更新、PIN表示、再生成 |
| cohost.update / cohost.login / cohost.logout / cohost.pin.view | 共同ホスト設定・認証・終了・認証情報表示 |
| comments.clear / comments.acceptance.update | コメント消去・受付変更 |
| session.list / operator.list | 他ユーザーのセッション一覧、招待・再設定情報を含むoperators一覧の重要読み取り |
| account.password.update / account.name.update | accountのpassword / name。一般プロフィール成功は必要な既存イベントの範囲に限定 |
| password_reset.complete | operator/linkで再設定リンクを消費してパスワード変更 |
| venue.enter / comments.post | 入場PIN・コメント送信の拒否、Origin・レート制限で元操作を識別 |
| connection.join | WS接続拒否・WSのOrigin拒否。operationは成功・拒否・失敗で同値 |

connection.rejected、rate_limit.check、origin.checkは採用しない。拒否・判定種別はeventが表し、operationにはlogin・venue.enter・comments.post・connection.join等の元操作を使う。connection.leaveも既存ws.closedで分類できるため追加しない。認証前の準備受付やcapture-test等の非監査操作では、今回の一覧外operationを動的生成せず省略する。

汎用の管理結果イベント、authz拒否、origin.rejected、rate_limit.blockedでは上表の該当操作だけをイベント単位で許可する。ws.connection.rejectedはconnection.joinのみ。専用イベントで一意なvenue.updated、cohost.changed・login・logout、comments.cleared・acceptance_updated、ws.accepted・closed・force_closed・terminate_failed・notice_failed、ws.authorization.revoked、cohost.expiredではoperationを省略し、イベント・理由から識別する。起動終了・内部障害・OTLP診断も原則省略する。operation省略時の集約キーは固定の未設定として扱う。未知値・URL・HTTPメソッド・関数名・自由入力からの生成は禁止。

残課題は各operationのイベント別許可表の実装時照合、固定Overflow組数の登録表への反映、時間境界・例外分離・通常再接続識別・requestId伝播・Better Auth結果取得の実行検証、保存先の閲覧監査取得可否。Overflow方式・初回単位・operationの採否は決定済み。

## Phase 2・Phase 3の到達点

2026-12-29時点の実装基準は `issue/poc-65` の `e0120e9`。Phase 2は設計完了、Phase 3-A〜3-Dは指定範囲の実装・検証完了。正式なCompose・Railwayの配備統合と本番展開は未着手。

| フェーズ | コミット | 確認したこと |
| --- | --- | --- |
| Phase 2：統合設計 | — | Pino・Allowlist投影・Logs SDK・Worker・有限キューを再利用。標準出力は常時維持し、OTLPは明示的に有効化。アプリの起動、HTTP、WebSocket、ヘルスをCollectorから独立させる。 |
| Phase 3-A：ロガーとSDK初期化 | `cdb8cca` | Allowlist投影を標準出力とOTLPで共用。時刻・属性・Severityを対応付け、SDK初期化失敗時も本番ビルドのHTTP・WebSocketが継続。 |
| Phase 3-B：Workerと有限キュー | `3bc174d` | 送信中を含め2,048件・概算2 MiB・保持60秒。同時1バッチ・既定最大256件。満杯時はOTLPの新着を破棄。公式Exporterが一時エラーを再試行し、アプリは最終失敗したバッチを再投入しない。Worker異常終了後はそのプロセスのOTLPを停止。 |
| Phase 3-C：OTLP通信と認証 | `894f6a5` | 公式HTTP/Protobuf、Basic認証、環境変数とSecretファイル。ローカルComposeで認証なし・誤認証は401、正常は200。256件の非圧縮バッチは1 MiB未満。Grafana Exploreで合成ログの到達を利用者が確認。 |
| Phase 3-D：障害・終了処理 | `e0120e9` | Nitroのshutdown・closeで同じ冪等な終了処理を共有。OTLP待機予算は1秒。期限に達すると送信中・待機中のレコードを解放しWorkerを終了。障害・高負荷のLinux Docker試験9ケースとSIGTERM試験7ケースが成功。 |
| Phase 3-E：Compose・Railway統合 | `dc9f9d3`＋計画書 | ローカルComposeのCollectorなし・あり・誤認証・停止復帰を検証済み。Railway向けはWAL初期化方式とPhase 1-D設定の再利用をローカルで確認。mac-stage適用は要承認。Phase 1-D構成での実Grafana到達は未検証。 |

Phase 3-Dの既存実行結果は `pnpm test` で17ファイル・82件成功、サーバーとテストの型検査成功。無応答のSIGTERM試験では、Workerの停止を含むOTLP終了処理は最大1,007 ms、コンテナの実終了は最大1,038 ms。1秒は送信待ち予算であり、実終了時間には後始末を含む。Railway上での実終了時間は未検証。

### Grafana到達確認

2026-12-29 17:26:41.116 JST、利用者がGrafana ExploreのLokiデータソースで `nitro.start` を確認。アプリの公式Exporterが生成した合成Protobufを非公開の一時サービスから既存の `mac-stage` PoC Collectorへ投入し、CollectorはHTTP 200・部分拒否0件を返した。検索条件は `{service_name="cp-lt"} | service_version="phase3c-1798532800270"`。この確認で使ったのは既存PoC Collectorへの試験経路であり、Phase 1-D候補の受信認証はローカルComposeで検証した。一時サービスは削除済み。

### 保留事項

- SDK公開APIから部分成功の拒否件数を取得できない。`exporterSucceeded` はExporterが成功を返したバッチ内のレコード数で、全件受理・Grafana到達の根拠には使わない。
- RailwayでPhase 1-D候補を使う正式な構成、新旧実トークンの交換、常設通知、既存root所有WALの移行は未検証。既存 `mac-stage` PoCは製品構成に切り替えていない。
- Phase 1-Cの終了コード137の状態・通知問題、Phase 1-Dで後回しにした容量・ディスク・複合障害試験は残課題として維持する。

## 実装と手順の参照先

- [ログ投影](../../../apps/server/utils/log-policy.ts)、[SDK初期化・標準出力・終了処理](../../../apps/server/utils/logger.ts)、[有限キュー](../../../apps/server/utils/bounded-logs.ts)、[Worker](../../../apps/server/utils/otlp-worker.ts)、[Nitroフック](../../../apps/server/plugins/logger.ts)
- [Collector運用・認証設定](collector-phase1d.md)、[Collector YAML](../collector-phase1d.yaml)、[Phase 3-E Compose統合の検証](phase3e-compose-results.md)、[Phase 3-E Railway統合計画](phase3e-railway-plan.md)
- [キューテスト](../../../apps/server/tests/bounded-logs.test.ts)、[Exporterテスト](../../../apps/server/tests/otlp-worker.test.ts)、[本番ビルド統合テスト](../../../tests/production.test.mts)
- [CP-LTの既存仕様・実装設計](https://outline-wiki.pitamai.com/doc/ke-guan-ce-xing-ji-pan-pinoopentelemetry-shi-yang-shi-zhuang-she-ji-mjkPQpvOrP)

現行の送信経路は `OTEL_LOGS_EXPORTER=otlp` で有限キューを使う。`CPLT_OTLP_BUFFER=bounded` は必須ではない。HTTP/Protobufの送信先は `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` を優先し、共通の `OTEL_EXPORTER_OTLP_ENDPOINT` も使える。認証ヘッダーは標準OTel変数または `CPLT_OTLP_HEADERS_FILE`。両方式を併用すると外部送信は無効になる。旧PoC文書にある別経路、設定値、未確認表記は各試験時点の記録として扱う。

## 再検証コマンド

基本の確認は `pnpm test`、`pnpm server:typecheck`、`pnpm exec tsc -p tests`。Collector統合を再検証するときは [Phase 3-E Compose統合の手順](phase3e-compose-results.md) を使用し、ローカルの隔離ネットワークと模擬受信器を使う。初期の負荷・終了試験は [再編前のGit履歴](https://github.com/otusoa/web-comment-viewer/tree/005020f1815f9319e83ef13173075b375aa6f592/tools) を参照する。
