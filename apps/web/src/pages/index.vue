<script setup lang="ts">
import IconDesktop from '~icons/fluent/desktop-24-regular'
import IconComment from '~icons/fluent/comment-24-regular'
import IconCheck from '~icons/fluent/checkmark-circle-24-regular'
import IconRefresh from '~icons/fluent/arrow-clockwise-24-regular'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import XpButton from '../components/xp/XpButton.vue'
import XpConfirmDialog from '../components/xp/XpConfirmDialog.vue'
import XpDialog from '../components/xp/XpDialog.vue'
import XpGroupBox from '../components/xp/XpGroupBox.vue'
import XpWindow from '../components/xp/XpWindow.vue'
import XpStatusBar from '../components/xp/XpStatusBar.vue'
import { usePwaMode } from '../composables/usePwaMode'
import { useVenueStatus } from '../composables/useVenueStatus'

const router = useRouter()
const showEntryConfirm = ref(false)
const showMacPwaNotice = ref(false)
const showInstallGuide = ref(false)
const showInstallationComplete = ref(false)
const installPrompt = ref<InstallPromptEvent>()
const installError = ref('')
const { isPwa, installationCompleted } = usePwaMode()
const { status, reconnecting } = useVenueStatus()
const isOpen = computed(() => status.value?.isOpen === true)
const isMacOS = /Macintosh|Mac OS X/.test(navigator.userAgent)
  && !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const statusText = computed(() => {
  if (!status.value) return reconnecting.value ? '再接続しています…' : '開催状態を確認しています…'
  if (!isOpen.value) return '現在、発表場は開かれていません。'
  return status.value.pinEnabled ? '開催中（入場にはPINが必要です）' : '開催中（PIN不要）'
})

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

let macPwaNoticeShown = false

function captureInstallPrompt(event: Event) {
  if (!('prompt' in event) || typeof event.prompt !== 'function') return
  event.preventDefault()
  installPrompt.value = event as InstallPromptEvent
}

async function installApp() {
  const prompt = installPrompt.value
  if (!prompt) return
  installPrompt.value = undefined
  installError.value = ''
  try {
    await prompt.prompt()
    await prompt.userChoice
  } catch {
    installError.value = 'インストールを開始できませんでした。ブラウザーのメニューからお試しください。'
  }
}

onMounted(() => {
  window.addEventListener('beforeinstallprompt', captureInstallPrompt)
})
onBeforeUnmount(() => {
  window.removeEventListener('beforeinstallprompt', captureInstallPrompt)
})

watch(installationCompleted, completed => {
  if (!completed) return
  installPrompt.value = undefined
  showMacPwaNotice.value = false
  showInstallGuide.value = false
  showInstallationComplete.value = true
})

watch(isOpen, open => {
  if (!open) showEntryConfirm.value = false
})

function enterPlayer() {
  showEntryConfirm.value = false
  if (isOpen.value) router.push('/rooms/1/player')
}

function requestPresenterEntry() {
  if (isMacOS && !isPwa.value && !macPwaNoticeShown) {
    macPwaNoticeShown = true
    showMacPwaNotice.value = true
    return
  }
  showEntryConfirm.value = true
}

function continueInBrowser() {
  showMacPwaNotice.value = false
  showEntryConfirm.value = true
}
</script>

<template>
  <main class="desktop">
    <XpWindow title="発表場">
      <div class="kv">
        <div>
          <p class="subtitle">プログラミング部</p>
          <h1 class="title"><i>ようこそ！</i></h1>
        </div>
        <img src="/favicon.svg" width="100" height="100" alt="イメージキャラクター" />
      </div>
      <XpGroupBox legend="参加方法を選んでください">
        <div class="choice">
          <XpButton class="icon-entry" :disabled="!isOpen" @click="requestPresenterEntry">
            <template #icon><IconDesktop /></template>登壇者</XpButton>
          <span>画面を共有してコメントを表示します。</span>
        </div>
        <div class="choice">
          <XpButton class="icon-entry" :disabled="!isOpen" @click="router.push('/rooms/1/post')">
            <template #icon><IconComment /></template>コメント場</XpButton>
          <span>発表を見ながらコメントを送ります。</span>
        </div>
      </XpGroupBox>
      <p>
        <RouterLink to="/capture-test">登壇の練習・画面収録の動作確認</RouterLink><br>入室せずにテストコメントを流せます。
      </p>
      <template #status>
        <XpStatusBar>
          <IconCheck v-if="isOpen" class="ui-icon icon-success" aria-hidden="true" />
          <IconRefresh v-else-if="reconnecting" class="ui-icon icon-warning" aria-hidden="true" />
          {{ statusText }}
        </XpStatusBar>
      </template>
    </XpWindow>
    <XpConfirmDialog v-if="showEntryConfirm" title="発表者入室の確認" confirm-label="入室する" @confirm="enterPlayer"
      @cancel="showEntryConfirm = false">
      <p>発表場に入場しますか？登壇者として参加している人のみお願いします。</p>
    </XpConfirmDialog>
    <XpConfirmDialog v-if="showMacPwaNotice" title="macOSをご利用の方へ"
      confirm-label="インストール方法を確認する" cancel-label="ブラウザのまま続ける"
      @confirm="showMacPwaNotice = false; showInstallGuide = true" @cancel="continueInBrowser">
      <p>macOSで画面共有を行う場合は、LTだんまくんをアプリ（PWA）としてインストールして利用することを強く推奨します。</p>
      <p>通常のブラウザから利用すると、発表資料の全画面表示時などに、コメント映像の更新が停止する場合があります。</p>
      <p>アプリとして利用することで、この問題を回避できる場合があります。</p>
    </XpConfirmDialog>
    <XpDialog v-if="showInstallGuide" title="アプリ（PWA）のインストール方法"
      @close="showInstallGuide = false">
      <p>ブラウザーによってインストール方法が異なります。次の手順をお試しください。</p>
      <ul>
        <li><strong>Safari:</strong> メニューバーの「ファイル」から「Dockに追加」を選びます。</li>
        <li><strong>Google Chrome:</strong> メニューから「アプリをインストール」または「ページをアプリとしてインストール」を選びます。</li>
        <li><strong>Microsoft Edge:</strong> メニューの「アプリ」から「このサイトをアプリとしてインストール」を選びます。</li>
        <li><strong>Firefox:</strong> macOS版には標準のPWAインストール機能がありません。Safari、Chrome、またはEdgeをお試しください。</li>
      </ul>
      <p>インストール後は、ブラウザー内のページではなく、Dockなどに追加された「LTだんまくん」のアプリを起動して登壇してください。</p>
      <p>インストールは任意です。通常のブラウザーからも登壇できます。</p>
      <XpButton v-if="installPrompt" @click="installApp">アプリをインストール</XpButton>
      <p v-if="installError" role="alert">{{ installError }}</p>
      <template #actions>
        <XpButton autofocus @click="showInstallGuide = false">閉じる</XpButton>
      </template>
    </XpDialog>
    <XpDialog v-if="showInstallationComplete" title="アプリをインストールしました"
      @close="showInstallationComplete = false">
      <IconCheck class="ui-icon icon-feedback icon-success" aria-hidden="true" />
      <p>インストールが完了しました。登壇するには、このブラウザーのページではなく、Dockなどに追加された「LTだんまくん」のアプリを起動してください。</p>
      <p>アプリを起動した後、その画面から登壇者として入室してください。このブラウザーから自動で登壇者画面へ移動することはありません。</p>
      <p>通常のブラウザーからの登壇も引き続き利用できます。</p>
      <template #actions>
        <XpButton autofocus @click="showInstallationComplete = false">閉じる</XpButton>
      </template>
    </XpDialog>
  </main>
</template>

<style scoped lang="scss">
.kv {
  display: flex;
  justify-items: center;
  gap: var(--xp-space);
  margin: var(--xp-space);
  justify-content: space-between;
}

.subtitle {
  font-size: 1.25rem;
  color: var(--xp-text-secondary);
  margin-bottom: 0;
}

.title {
  font-size: 2rem;
  color: var(--xp-accent);
  margin: 1rem;
}

.choice {
  display: grid;
  grid-template-columns: 8rem 1fr;
  align-items: center;
  gap: var(--xp-space);

  &+& {
    margin-top: var(--xp-space);
    border-top: 1px solid #d0d0bf;
    padding-top: var(--xp-space);
  }

  button {
    min-height: 2.75rem;
  }

  @media (max-width: 28rem) {
    grid-template-columns: 1fr;
    gap: 0.5rem;
    text-align: center;
  }
}
</style>
