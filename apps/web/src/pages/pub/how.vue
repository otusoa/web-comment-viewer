<script setup lang="ts">
import IconComment from '~icons/fluent/comment-24-regular'
import IconDesktop from '~icons/fluent/desktop-24-regular'
import IconShield from '~icons/fluent/shield-24-regular'
import IconInfo from '~icons/fluent/info-24-regular'
import { ref } from 'vue'
import XpWindow from '../../components/xp/XpWindow.vue'
import XpTabs from '../../components/xp/XpTabs.vue'
import XpGroupBox from '../../components/xp/XpGroupBox.vue'
import XpButton from '../../components/xp/XpButton.vue'
import XpStatusBar from '../../components/xp/XpStatusBar.vue'
import { useHead } from '@unhead/vue'

const active = ref('participant')
const isMac = /Macintosh/.test(navigator.userAgent)
const tabs = [
  { id: 'participant', label: '参加者' },
  { id: 'presenter', label: '登壇者' },
  { id: 'admin', label: '管理者' },
  { id: 'details', label: 'アプリの詳細' }
]

useHead({
  title: '使い方・アプリ詳細',
})

</script>

<template>
  <main class="desktop">
    <XpWindow class="help-window" title="使い方・アプリ詳細" closable @close="$router.push('/')">
      <div class="kv">
        <img src="/favicon.svg" width="56" height="56" alt="" />
        <h1 class="title"><i>ようこそ！使い方の解説とこのアプリの詳細だよ</i></h1>
      </div>
      <XpTabs v-model="active" label="参加方法" :tabs="tabs">
        <template #icon-participant><IconComment /></template>
        <template #icon-presenter><IconDesktop /></template>
        <template #icon-admin><IconShield /></template>
        <template #icon-details><IconInfo /></template>
        <template #participant>
          <XpGroupBox legend="コメントを送る（参加者はこちら！）">
            <ol>
              <li>トップページで「コメント場」を選びます。</li>
              <li>PINを求められたら、主催者から案内された6桁の数字を入力します。</li>
              <li>コメントを25文字以内で入力し、「送信」またはEnterキーを押します。</li>
            </ol>
          </XpGroupBox>
          <p class="hint">送信したコメントは登壇者の画面に流れます。また、DBには保存されません</p>
          <p class="hint"><a href="https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/5yc5yqg6icf5zcr44gr-aTDvVmSOam"
              target="_blank" rel="noopener noreferrer">Wikiの参加者向けガイド（別タブで開く）</a></p>
        </template>

        <template #presenter>
          <XpGroupBox legend="発表資料にコメントを重ねる">
            <ol>
              <li>トップページで「登壇者」を選び、「入室する」を押します。</li>
              <li>「画面収録開始」を押し、発表資料のウィンドウを選びます。</li>
              <li>プレイヤーを「全画面」にして、会場のスクリーンに映します。</li>
              <li>発表が終わったら右上の「×」を押し、「退出する」を選びます。</li>
            </ol>
          </XpGroupBox>
          <p class="hint">画面共有には対応ブラウザと、HTTPSまたはlocalhostでの接続が必要です。</p>
          <p class="hint">
            画面共有した際、全画面のまま資料に戻るには、
            <template v-if="isMac">Macでは<code>⌘ + Tab</code></template>
            <template v-else>Windowsでは<code>Alt + Tab</code></template>
            を使い、ウィンドウを選択してください。
          </p>
          <p class="hint"><a href="https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/55m75aoh6icf5zcr44gr-j9Oxigy35F"
              target="_blank" rel="noopener noreferrer">Wikiの登壇者向けガイド（別タブで開く）</a></p>
          <XpGroupBox legend="Macで登壇する場合（PWA）">
            <p>Macで画面共有する場合は、LTだんまくんをアプリ（PWA）として起動することを推奨します。発表資料を全画面に切り替えたときに、共有映像が止まる問題を回避できる場合があります。</p>
            <ol>
              <li>HTTPSの発表場を開き、Safariでは「ファイル」から「Dockに追加」、Chromeではメニューから「アプリをインストール」などを選びます。</li>
              <li>追加したLTだんまくんをDockやアプリ一覧から起動し、「登壇者」から入室します。</li>
              <li>本番前に、使用する会議ツールで共有映像と弾幕が更新されることを確認します。</li>
            </ol>
            <p class="hint"><a href="https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/pwa-tiJZ7yUdC8"
                target="_blank" rel="noopener noreferrer">WikiのPWA利用ガイド（別タブで開く）</a></p>
          </XpGroupBox>
        </template>

        <template #admin>
          <XpGroupBox legend="発表場を開く・閉じる">
            <ol>
              <li>トップページ下部の「管理者ログイン」からログインします。</li>
              <li>「全般」で「開催開始」を選び、「適用」を押して確定します。</li>
              <li>PIN認証が有効な場合は「入場用PIN」を参加者と登壇者に伝えます。</li>
              <li>すべての発表が終わったら「開催終了」を選び、「適用」を押します。</li>
            </ol>
          </XpGroupBox>
          <p class="hint">開催を終了すると、参加者と登壇者が退出し、コメント履歴が削除されます。</p>
          <p class="hint"><a href="https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/566h55cg6icf5zcr44gr-tkZ82X3jEw"
              target="_blank" rel="noopener noreferrer">Wikiの管理者向けガイド（別タブで開く）</a></p>
        </template>

        <template #details>
          <XpGroupBox legend="特許周り・アプリ詳細">
            <h3>このアプリについて</h3>
            <p>
              LTや勉強会で、参加者がブラウザから投稿したコメントを登壇者の画面に弾幕として重ねるアプリです。登壇者はタブや画面共有などして、プロジェクターなどに表示します。画面共有の映像は登壇者のブラウザ内で処理し、サーバーはコメントと開催状態を配信します。
              1つの発表場で、同時に1人が登壇できます。
            </p>
            <p>
              管理者・運営者はアカウントでログインします。登壇者・参加者はアカウント登録不要です。管理者は、共通のPINコードによる入場制限を設定できます。
            </p>
            <h4>スペシャルサンクス</h4>
            <p>
              なお、このアプリは、元の <a href="https://github.com/yuito-it/discord-comment-viewer" target="_blank"
                rel="noopener noreferrer">yuito-it/discord-comment-viewer</a>
              に着想をえて、学校の部で使う用に拡張しました。
            </p>
            <h3>特許周り</h3>
            <p>
              本アプリは、株式会社ドワンゴが保有するコメント表示・配信に関する特許を考慮し、以下の設計方針を採用しています。
            </p>
            <ul>
              <li>動画の配信や保存を行わず、画面キャプチャの映像はブラウザ内で処理します。</li>
              <li>コメントと動画の再生時間との関連付けを行いません。</li>
              <li>
                コメントの垂直方向の表示位置は乱数によって決定します。
                <ul>
                  <li>コメント間の衝突判定、追いつき判定および重複回避のための表示位置制御を行いません。</li>
                </ul>
              </li>
            </ul>
            <p>
              なお、本記載は第三者の特許権を侵害しないことを保証するものではありません。
            </p>
            <p>
              本アプリは、LTや勉強会などにおけるリアルタイムなコミュニケーションを目的としています。
              これらの設計方針は、今後の機能追加に際しても考慮するものとします。
            </p>
          </XpGroupBox>
          <p class="hint"><a href="https://outline-wiki.pitamai.com/s/f026ac66-dd2d-47fa-8f7f-4385d5fd3490/doc/5yip55so44ks44kk44oj-m1p3xTZuHc"
              target="_blank" rel="noopener noreferrer">Wikiの利用ガイド（別タブで開く）</a></p>
        </template>
      </XpTabs>
      <div class="window-actions">
        <XpButton @click="$router.push('/')">トップに戻る</XpButton>
      </div>
      <template #status>
        <XpStatusBar>LT だんまくん ヘルプ</XpStatusBar>
      </template>
    </XpWindow>
  </main>
</template>

<style scoped>
.desktop {
  --xp-window-width: 38rem;
  --help-window-height: 34rem;
  grid-template-columns: minmax(0, 1fr);
}

.desktop>.help-window {
  box-sizing: border-box;
  height: min(var(--help-window-height), calc(100dvh - 2 * var(--xp-space)));
  overflow: auto;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
}

.help-window :deep(.window-body),
.help-window :deep(.xp-tabs) {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr) auto;
  min-height: 0;
  min-width: 0;
}

.help-window :deep([role="tabpanel"]:not([hidden])) {
  min-height: 0;
  overflow: auto;
}

@media (max-height: 26rem) {
  .help-window .kv {
    display: none;
  }

  .help-window :deep(.window-body) {
    grid-template-rows: minmax(0, 1fr) auto;
  }
}

.kv {
  display: flex;
  align-items: center;
  gap: var(--xp-space);
  margin-bottom: var(--xp-space);
}

.title {
  margin: 0;
  color: var(--xp-accent);
  font-size: clamp(1.1rem, 4vw, 1.5rem);
}

ol {
  padding-left: 1.5rem;
  margin: .5rem 0;
}

li+li {
  margin-top: .75rem;
}

.hint {
  margin: var(--xp-space) 0 0;
}

.hint + fieldset {
  margin-top: var(--xp-space);
}
</style>
