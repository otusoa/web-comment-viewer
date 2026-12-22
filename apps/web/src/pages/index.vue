<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import SiteFooter from '../components/site/SiteFooter.vue'
import XpButton from '../components/xp/XpButton.vue'
import XpConfirmDialog from '../components/xp/XpConfirmDialog.vue'
import XpGroupBox from '../components/xp/XpGroupBox.vue'
import XpWindow from '../components/xp/XpWindow.vue'
import XpStatusBar from '../components/xp/XpStatusBar.vue'
import { useVenueStatus } from '../composables/useVenueStatus'

const router = useRouter()
const showEntryConfirm = ref(false)
const { status, reconnecting } = useVenueStatus()
const isOpen = computed(() => status.value?.isOpen === true)
const statusText = computed(() => {
  if (!status.value) return reconnecting.value ? '再接続しています…' : '開催状態を確認しています…'
  if (!isOpen.value) return '現在、発表場は開かれていません。'
  return status.value.pinEnabled ? '開催中（入場にはPINが必要です）' : '開催中（PIN不要）'
})

watch(isOpen, open => {
  if (!open) showEntryConfirm.value = false
})

function enterPlayer() {
  showEntryConfirm.value = false
  if (isOpen.value) router.push('/rooms/1/player')
}
</script>

<template>
  <div class="home">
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
            <XpButton :disabled="!isOpen" @click="showEntryConfirm = true">登壇者</XpButton>
            <span>画面を共有してコメントを表示します。</span>
          </div>
          <div class="choice">
            <XpButton :disabled="!isOpen" @click="router.push('/rooms/1/post')">コメント場</XpButton>
            <span>発表を見ながらコメントを送ります。</span>
          </div>
        </XpGroupBox>
        <p><RouterLink to="/capture-test">登壇の練習・画面収録の動作確認</RouterLink><br>入室せずにテストコメントを流せます。</p>
        <template #status>
          <XpStatusBar>{{ statusText }}</XpStatusBar>
        </template>
      </XpWindow>
      <XpConfirmDialog v-if="showEntryConfirm" title="発表者入室の確認" confirm-label="入室する" @confirm="enterPlayer"
        @cancel="showEntryConfirm = false">
        <p>発表場に入場しますか？登壇者として参加している人のみお願いします。</p>
      </XpConfirmDialog>
    </main>
    <SiteFooter />
  </div>
</template>

<style scoped lang="scss">
.kv {
  display: flex;
  justify-items: center;
  gap: var(--xp-space);
  margin: var(--xp-space);
  justify-content: space-between;
}

.home {
  display: grid;
  grid-template-rows: 1fr auto;
  min-height: 100dvh;
}

.desktop {
  min-height: auto;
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
