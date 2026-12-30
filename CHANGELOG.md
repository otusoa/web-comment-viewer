# Changelog

## [1.13.0](https://github.com/otusoa/web-comment-viewer/compare/v1.12.0...v1.13.0) (2026-12-30)


### Features

* **admin:** 運営者UUIDの照合機能とEnterキーでのコメント送信に対応 ([4bdbfc6](https://github.com/otusoa/web-comment-viewer/commit/4bdbfc61b1f2901b1de93af1082e549f07a47ef7))
* 運営者UUIDの照合機能、Enterキーでのコメント送信に対応 ([898c2c0](https://github.com/otusoa/web-comment-viewer/commit/898c2c02062556eb30ac1d6d11744df39a28a919))


### Bug Fixes

* **how:** 使い方の項目を更新 ([0bac75a](https://github.com/otusoa/web-comment-viewer/commit/0bac75a781c814e38dfd365c46955ee336bb4102))

## [1.12.0](https://github.com/otusoa/web-comment-viewer/compare/v1.11.0...v1.12.0) (2026-12-30)


### Features

* **audit-loggings:** HTTPのrequestId伝播を実装 ([dcd8b2c](https://github.com/otusoa/web-comment-viewer/commit/dcd8b2ca699ef8450fe8da809fcf6315fd3eaf78))
* **compose:** Collectorを任意導入できるotelプロファイルを追加 ([dc9f9d3](https://github.com/otusoa/web-comment-viewer/commit/dc9f9d34a9d341d4bf9f3bc3e55de674ba56bb8a))
* **logging:** OTLP有限キューのバッチサイズを256件に変更し負荷・WAL検証を追加 ([badeeb3](https://github.com/otusoa/web-comment-viewer/commit/badeeb3b6b3d827601bad6d65cb3601d22be572e))
* **logging:** OTLP有限キューの送信・破棄とWorker停止処理を統合 ([3bc174d](https://github.com/otusoa/web-comment-viewer/commit/3bc174dd8e404f2d7762e3abfb05a91aea888e73))
* **logging:** OTLP送信にCollectorのBasic認証とSecretファイル対応を追加 ([894f6a5](https://github.com/otusoa/web-comment-viewer/commit/894f6a539ee7ad62db5b5e7e58d55195831a6218))
* **logging:** PinoとOTLPでログ投影を共用しSDK初期化失敗を分離 ([cdb8cca](https://github.com/otusoa/web-comment-viewer/commit/cdb8cca1c9e053b47036ab663ea3fc703735cecc))
* **loggings:** HTTP監査に拒否・機密閲覧・実行者の記録を補完 ([5e350ab](https://github.com/otusoa/web-comment-viewer/commit/5e350ab0af0c0c347611483b7f3e52136ccbe702))
* **logging:** イベント別投影・拒否集約と認証・運営者操作の監査ログを追加 ([03a72c9](https://github.com/otusoa/web-comment-viewer/commit/03a72c960b831feb43d9ec102a054da0acaba808))
* **logging:** 機密情報の出力を制限し公式OTLP Exporterに有限キューを追加 ([5c1a6e0](https://github.com/otusoa/web-comment-viewer/commit/5c1a6e0dd5bbf11a713be99cb92167d99f3fd2de))
* **observability:** ローカルComposeでのCollector運用とGrafana接続を整備 ([8ebb888](https://github.com/otusoa/web-comment-viewer/commit/8ebb888823b9769ad321820b853b913f650868a9))
* **observability:** 可観測性基盤（Pino・OTLP・Collector・HTTP監査ログ）を実装 ([d276294](https://github.com/otusoa/web-comment-viewer/commit/d276294e31b8bb946e447a1aa35c32188f544a35))
* **otel:** Railway向けCollectorに永続キューと認証設定を追加 ([ac1b644](https://github.com/otusoa/web-comment-viewer/commit/ac1b644e693410d15e4b17f55322d19a171beae9))
* **otel:** Railway向けCollectorに永続キューと認証設定を追加 ([0552a4c](https://github.com/otusoa/web-comment-viewer/commit/0552a4cf4b433602e8951aa27aaebc098e424870))


### Bug Fixes

* **logging:** OpenTelemetry Logs SDKを直接利用し終了時のOTLP送信を期限内に停止 ([7eff2e4](https://github.com/otusoa/web-comment-viewer/commit/7eff2e41fa2d6a482708608c7b4199033b9e1de8))
* **logging:** OTLPの終了期限を一本化しWorkerの停止処理を検証 ([e0120e9](https://github.com/otusoa/web-comment-viewer/commit/e0120e9055ae89a99294bf0857bfe5d1bcd224fd))
* **observability:** レビュー指摘の監査・終了処理・CIテスト環境を修正 ([5097b9a](https://github.com/otusoa/web-comment-viewer/commit/5097b9a2779b7d078f13872d8eede34ee1fff145))

## [1.11.0](https://github.com/otusoa/web-comment-viewer/compare/v1.10.1...v1.11.0) (2026-12-29)


### Features

* **invitation:** PIN付き招待リンクからの自動入場を追加 ([996f765](https://github.com/otusoa/web-comment-viewer/commit/996f7650dc4d31af2b7f124f9b28a06ffe267127))


### Bug Fixes

* **deps:** update dependency h3 to v2.1.2 ([#35](https://github.com/otusoa/web-comment-viewer/issues/35)) ([a64de1a](https://github.com/otusoa/web-comment-viewer/commit/a64de1ab4463f5dac65db63d873f112f595bd1a0))
* **server:** Graceful Shutdown時のWebSocket残留による停止遅延を解消 ([7320fb6](https://github.com/otusoa/web-comment-viewer/commit/7320fb6c7dae917edb57272c18819792a12be3b5))
* **server:** player.join前の未登録WebSocketも終了時の強制切断対象にする ([0a0efdf](https://github.com/otusoa/web-comment-viewer/commit/0a0efdf83527e5afbcfb79b04ad226d32f4d0c5c))
* **server:** 応答しないWebSocketを期限付きで強制切断する処理を追加 ([26661fc](https://github.com/otusoa/web-comment-viewer/commit/26661fc6ce75b65a3d18167862a1dfd09932ef45))
* **server:** 終了時のWebSocket切断をcloseフックからshutdownフックへ移動 ([a342f82](https://github.com/otusoa/web-comment-viewer/commit/a342f820ed7dd8e0c5c5b28f8cf0b2930f522d24))
* **socket-channels:** WebSocket の強制切断に失敗した接続にはws.terminate_failed だけを記録し、後続の接続も処理します。回帰テストを追加 ([ce414d3](https://github.com/otusoa/web-comment-viewer/commit/ce414d32691851c8574226146ba4d39687258529))

## [1.10.1](https://github.com/otusoa/web-comment-viewer/compare/v1.10.0...v1.10.1) (2026-12-26)


### Bug Fixes

* **ui:** アイコンを追加 ([b77eda8](https://github.com/otusoa/web-comment-viewer/commit/b77eda8aa7a62e0184abb91d677965e80e2aaf63))

## [1.10.0](https://github.com/otusoa/web-comment-viewer/compare/v1.9.1...v1.10.0) (2026-12-26)


### Features

* **venue:** コメント投稿の一時停止・再開と弾幕消去を追加 ([ecc2102](https://github.com/otusoa/web-comment-viewer/commit/ecc2102ff7fb69a4d5480627ddd281e7bf87991c))
* **venue:** コメント投稿の一時停止・再開と弾幕消去を追加 ([041a448](https://github.com/otusoa/web-comment-viewer/commit/041a448eddcd548774b7f2c91349a7fd23876041))


### Bug Fixes

* **adminPanel:** 開催状態が変わって緊急操作を中止した場合、管理画面に「開催状態が変更されたため、操作を中止しました。」と表示する ([95f8bb4](https://github.com/otusoa/web-comment-viewer/commit/95f8bb400dc8d33057e319a01e3ed66c475a619d))
* **comment:** 先ほどのコミットのレビューバックを反映して修正。バグ修正中心 ([8e941a6](https://github.com/otusoa/web-comment-viewer/commit/8e941a61b4e29ea80f526db4859a2b20671bbe08))
* **player-ws:** 古い接続が4007を受信できない場合の修正 ([942f268](https://github.com/otusoa/web-comment-viewer/commit/942f2686b959aac2c47e3ad23635f5cd38e86127))
* **player:** 再接続時に同じ登壇者へ登壇枠を引き継ぐ ([645e171](https://github.com/otusoa/web-comment-viewer/commit/645e171159319872100bf068b81dd6a848cb8d95))

## [1.9.1](https://github.com/otusoa/web-comment-viewer/compare/v1.9.0...v1.9.1) (2026-12-26)


### Bug Fixes

* **errorハンドリング:** ヘッダーのロール確認周りをエラーに強くした ([d89db40](https://github.com/otusoa/web-comment-viewer/commit/d89db407e593271e0f878e341b03e0e1a8adfe16))
* **role-stetus-header:** ヘッダーの状態管理を修正 ([2a4397d](https://github.com/otusoa/web-comment-viewer/commit/2a4397dd032af69f62cdda508c138af639aa0c8d))
* 別ウィンドウから戻った場合に表示が更新されない可能性を修正 ([29af4b4](https://github.com/otusoa/web-comment-viewer/commit/29af4b452ec8d3e197556132ffcefadf0fd9965f))

## [1.9.0](https://github.com/otusoa/web-comment-viewer/compare/v1.8.0...v1.9.0) (2026-12-26)


### Features

* **auth:** 管理者・運営者のセッション一覧と個別失効を追加 ([dd07dc3](https://github.com/otusoa/web-comment-viewer/commit/dd07dc32a57d198c69adeb730fe8209ba421349d))
* **管理者機能を追加:** j管理者不在でも使えるよ!。大量のdiffテロを追加 ([7e10da5](https://github.com/otusoa/web-comment-viewer/commit/7e10da59ab95b817df58f5b6ff40c84f13545176))


### Bug Fixes

* **auth:** セッション失効範囲の明確化と管理画面の改善 ([555e00d](https://github.com/otusoa/web-comment-viewer/commit/555e00d957d176b68c8345352e0d7f8cdcf83656))

## [1.8.0](https://github.com/otusoa/web-comment-viewer/compare/v1.7.0...v1.8.0) (2026-12-25)


### Features

* macOSでのPWA利用を推奨する案内を追加 ([b286dd8](https://github.com/otusoa/web-comment-viewer/commit/b286dd8bc65fe35913fe21626f68037c4c4cfead))
* PWAインストール完了時の通知機能を追加し、インストールガイドを更新 ([2d14811](https://github.com/otusoa/web-comment-viewer/commit/2d148116cf2ea7658bb06408d8650402dc8ca6d2))

## [1.7.0](https://github.com/otusoa/web-comment-viewer/compare/v1.6.2...v1.7.0) (2026-12-25)


### Features

* **pwa:** PWA機能の改善とインストール手順の追加 ([e388832](https://github.com/otusoa/web-comment-viewer/commit/e3888326eb9f04dbeeaa33bd66e5d37b1d9d5b08))
* **pwa:** PWA機能を追加し、アプリのインストール方法を説明 ([84e5e6e](https://github.com/otusoa/web-comment-viewer/commit/84e5e6ec9179efb822c2c49eb4d4f508e96a61b7))
* **pwa:** ショートカットを追加してアプリのナビゲーションを改善 ([1942f73](https://github.com/otusoa/web-comment-viewer/commit/1942f73dd46a7485c7fc51eee2ea8ba9eb4dd7f5))

## [1.6.2](https://github.com/otusoa/web-comment-viewer/compare/v1.6.1...v1.6.2) (2026-12-25)


### Bug Fixes

* **ui, lan:** サイトヘッダーとユーザーロール管理機能を追加し、UIを改善。 ([2d38d11](https://github.com/otusoa/web-comment-viewer/commit/2d38d11b6af59fd6d4c75da75c6a2a46827d05a2))
* **ui:** macOS向けの画面共有に関する注意事項を追加し、UIを改善 ([a3cddea](https://github.com/otusoa/web-comment-viewer/commit/a3cddea020fc5558f2920cd4299df7cc6ca98b76))

## [1.6.1](https://github.com/otusoa/web-comment-viewer/compare/v1.6.0...v1.6.1) (2026-12-25)


### Bug Fixes

* **ci:** PRレビュー指摘に基づきワークフローと手順を修正 ([d4f6777](https://github.com/otusoa/web-comment-viewer/commit/d4f677758eab0a61a0d7b4cd5b8f2755c7bf3cc6))
* **ci:** 手動再公開時の共有タグ保護とタグ検証を強化 ([651a9dd](https://github.com/otusoa/web-comment-viewer/commit/651a9ddd3bf307a84345e26295d94eda09a93957))
* **docker:** SQLite保存先の固定とリリースタグ手動再公開に対応 ([b073497](https://github.com/otusoa/web-comment-viewer/commit/b073497de6d6de71418a92e391007c02db856dd9))

## [1.6.0](https://github.com/otusoa/web-comment-viewer/compare/v1.5.0...v1.6.0) (2026-12-25)


### Features

* 共同ホスト機能にキャッシュ機能を追加 ([36d9a82](https://github.com/otusoa/web-comment-viewer/commit/36d9a82fa8b83d02725c3b63c52dc96c63e66107))
* 共同ホスト機能に統計設定を追加し、管理者の統計情報を更新 ([b1b4d7b](https://github.com/otusoa/web-comment-viewer/commit/b1b4d7b5860bef172b391658a4f2a75151469c4d))


### Bug Fixes

* TurnstileWidgetに進行状況表示を追加し、useTurnstileのチェック状態を管理 ([1eddadf](https://github.com/otusoa/web-comment-viewer/commit/1eddadf603753072ab8c16ba6e7564d05f9342dc))
* 修正された依存関係のバージョン指定と renovate.json の設定を更新 ([8ea3d70](https://github.com/otusoa/web-comment-viewer/commit/8ea3d70c9613c8f534800ff3dc1d7778204685c9))

## [1.5.0](https://github.com/otusoa/web-comment-viewer/compare/v1.4.0...v1.5.0) (2026-12-24)


### Features

* 共同ホスト機能を追加 ([9930198](https://github.com/otusoa/web-comment-viewer/commit/9930198049bba7942106d053eaddaa27126c91c6))
* 共同ホスト機能を追加し、複数人での開催運営に対応。認証のレートリミット周りを改善 ([b30ef74](https://github.com/otusoa/web-comment-viewer/commit/b30ef741e746316347f5b996a2e229f3c496d01e))


### Bug Fixes

* HTTP環境で共同ホストのログイン状態が維持されない問題を修正 ([ea231c9](https://github.com/otusoa/web-comment-viewer/commit/ea231c90d9ec2e5a9887bd3b74104c2c209d4978))
* ログイン受付票を署名付きCookie方式に変更し、大量発行による認証妨害を防止 ([0a998c4](https://github.com/otusoa/web-comment-viewer/commit/0a998c48dc237cfb3c1ad49144a364ec55d45997))
* 共同ホストの入場時にPIN入力が免除されない問題を修正 ([7da009f](https://github.com/otusoa/web-comment-viewer/commit/7da009f45b5a800990313aa1c8c3f8b16e7bf1e2))
* 共同ホスト認証のIP単位の試行制限を50回に緩和 ([b1d2b75](https://github.com/otusoa/web-comment-viewer/commit/b1d2b7547949b49637af5ac6624d7b5cf6d2097e))
* 管理者と共同ホストの同時ログインによる認証競合を解消 ([d384936](https://github.com/otusoa/web-comment-viewer/commit/d384936bc72b8ef787749d4421f1a6d16c4da48a))
* 管理者と共同ホストの同時ログインをサーバー側で排他制御 ([1b592fc](https://github.com/otusoa/web-comment-viewer/commit/1b592fc1c675d7a965fb935627287bdb644e3b25))

## [1.4.0](https://github.com/otusoa/web-comment-viewer/compare/v1.3.0...v1.4.0) (2026-12-24)


### Features

* エラーページとエラーハンドラーを追加し、HTTPエラーに対する処理を実装 ([ee9974e](https://github.com/otusoa/web-comment-viewer/commit/ee9974eed334a90680b0c90e69114929540c6ff7))
* ルーターのエラーハンドリングを改善し、ナビゲーション失敗時の状態管理を追加 ([5a31a00](https://github.com/otusoa/web-comment-viewer/commit/5a31a00d8f06dd848d3d2ac3b93c55bee4e7eef6))

## [1.3.0](https://github.com/otusoa/web-comment-viewer/compare/v1.2.0...v1.3.0) (2026-12-23)


### Features

* **danbench:** CIなど用にbenchマークを追加 ([c6d050a](https://github.com/otusoa/web-comment-viewer/commit/c6d050ab134ba75f4125ee37380a8bf585f1cd63))
* **danbench:** danbench用のDockerfileを追加し、負荷試験機能を強化 ([5400210](https://github.com/otusoa/web-comment-viewer/commit/5400210d5b80df21f642009b9572f99749c3d4e4))
* danbench導入とコメント配信の性能改善、Linux品質チェックCIを追加 ([5b89424](https://github.com/otusoa/web-comment-viewer/commit/5b89424af52e6721c6986188bb387418b2c0ddc6))


### Bug Fixes

* tsconfig.jsonの設定を整理し、不要なファイルを除外 ([7e76cf9](https://github.com/otusoa/web-comment-viewer/commit/7e76cf9bc3c889d849682afb37d52fe73c90405d))


### Performance Improvements

* **comment, 参加者:** 非効率な処理を改善し、参加者側に参加者のコメントがいかないように効率化 ([07c18be](https://github.com/otusoa/web-comment-viewer/commit/07c18beddc2b0e6e57878e9afcaab2f7f59fa2cf))

## [1.2.0](https://github.com/otusoa/web-comment-viewer/compare/v1.1.0...v1.2.0) (2026-12-23)


### Features

* **invitation:** ルーム招待機能を追加し、テストを実装 ([9304dc1](https://github.com/otusoa/web-comment-viewer/commit/9304dc195f074c80dc0bbe0dcdcbdb2da4e1cf79))
* **invitation:** ルーム招待機能を追加し、テストを実装 ([07b1d3d](https://github.com/otusoa/web-comment-viewer/commit/07b1d3d9e5434e7321b4ec0de7a4951f42c71807))
* **player:** セットアップウィザードでわかりやすくした。そしてテスト画面も刷新 ([e6a4afd](https://github.com/otusoa/web-comment-viewer/commit/e6a4afd85e7165590f4788dd1f7aed6d2e65d868))
* **player:** 登壇準備ウィザードと登壇練習モードを導入し、画面共有のUXを改善 ([c8963cd](https://github.com/otusoa/web-comment-viewer/commit/c8963cdbf243711cfbb457d5977acadae97cb4d4))
* **PresenterPlayer:** ガイドステップの進捗表示を追加し、戻る通知を実装 ([5adccbb](https://github.com/otusoa/web-comment-viewer/commit/5adccbb2559a7460cbcffadbc8b2e2e82e71f6f8))


### Bug Fixes

* **AdminTabs:** 修正されたタブの条件に基づいてルームコピー機能を更新 ([080ff52](https://github.com/otusoa/web-comment-viewer/commit/080ff521c9226a8d330d3189a9997a0f867093b9))
* **player:** Firefox向けの小窓機能の改善とエラーメッセージの更新 ([688dbac](https://github.com/otusoa/web-comment-viewer/commit/688dbac7fadf7a4f93d044d1c1393ec843488c67))
* **player:** Firefox向けの小窓機能の改善とエラーメッセージの更新 ([2572d92](https://github.com/otusoa/web-comment-viewer/commit/2572d923817b98f46083a89fe10e10757d763b75))
* **player:** 小窓機能の改善とキャプチャ設定の更新 ([f5545a9](https://github.com/otusoa/web-comment-viewer/commit/f5545a93c177848216266632b7f8f9255d7a706a))
* **player:** 消し忘れたコードを消す ([f5cc391](https://github.com/otusoa/web-comment-viewer/commit/f5cc39195ceeef023a5e5a0641f8e6474676b69a))
* 診断結果のコピー失敗、画面収録の警告が表示されないを改善 ([aa2c2bc](https://github.com/otusoa/web-comment-viewer/commit/aa2c2bcb34fc6a8e95050c5849440c979d98dcb5))

## [1.1.0](https://github.com/otusoa/web-comment-viewer/compare/v1.0.0...v1.1.0) (2026-12-21)


### Features

* **DanmakuComment:** 最低表示時間を追加し、アニメーションの動作を改善 ([41f3f64](https://github.com/otusoa/web-comment-viewer/commit/41f3f6466321a4f22f5e74c86a2cc3add21761d0))
* **player:** 小窓機能のエラーハンドリングを強化し、コメント表示を改善 ([41f3f64](https://github.com/otusoa/web-comment-viewer/commit/41f3f6466321a4f22f5e74c86a2cc3add21761d0))
* 収録設定にカーソル表示オプションを追加し、画面共有機能を改善 ([bef8b5c](https://github.com/otusoa/web-comment-viewer/commit/bef8b5c1dcb325d5847f89dd09ff03f6a642f5e0))
