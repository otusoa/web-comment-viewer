<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import XpButton from '../components/xp/XpButton.vue'
import XpConfirmDialog from '../components/xp/XpConfirmDialog.vue'
import XpGroupBox from '../components/xp/XpGroupBox.vue'
import XpWindow from '../components/xp/XpWindow.vue'

const router = useRouter()
const showEntryConfirm = ref(false)

function enterPlayer() {
  showEntryConfirm.value = false
  router.push('/rooms/1/player')
}
</script>

<template>
  <main class="desktop">
    <XpWindow title="発表場">
      <p class="subtitle">プログラミング部</p>
      <h1 class="title"><i>ようこそ！</i></h1>
      <XpGroupBox legend="参加方法を選んでください">
        <div class="choice">
          <XpButton @click="showEntryConfirm = true">登壇者</XpButton>
          <span>画面を共有してコメントを表示します。</span>
        </div>
        <div class="choice">
          <XpButton @click="router.push('/rooms/1/post')">コメント場</XpButton>
          <span>発表を見ながらコメントを送ります。</span>
        </div>
      </XpGroupBox>
      <div class="window-actions">
        <RouterLink to="/how">使い方はこちら</RouterLink>
      </div>
    </XpWindow>
    <XpConfirmDialog
      v-if="showEntryConfirm"
      title="発表者入室の確認"
      confirm-label="入室する"
      @confirm="enterPlayer"
      @cancel="showEntryConfirm = false"
    >
      <p>発表場に入場しますか？登壇者として参加している人のみお願いします。</p>
    </XpConfirmDialog>
  </main>
</template>

<style scoped lang="scss">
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
