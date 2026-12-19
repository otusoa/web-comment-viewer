<script setup lang="ts">
import XpButton from '../components/xp/XpButton.vue'
import XpGroupBox from '../components/xp/XpGroupBox.vue'
import XpWindow from '../components/xp/XpWindow.vue'
</script>

<template>
  <main class="desktop">
    <XpWindow title="発表場">
      <p class="subtitle">プログラミング部</p>
      <h1 class="title"><i>ようこそ！</i></h1>
      <XpGroupBox legend="参加方法を選んでください">
        <div class="choice">
          <XpButton @click="$router.push('/rooms/1/player')">登壇者</XpButton>
          <span>画面を共有してコメントを表示します。</span>
        </div>
        <div class="choice">
          <XpButton @click="$router.push('/rooms/1/post')">コメント場</XpButton>
          <span>発表を見ながらコメントを送ります。</span>
        </div>
      </XpGroupBox>
      <div class="window-actions">
        <RouterLink to="/how">使い方はこちら</RouterLink>
      </div>
    </XpWindow>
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
