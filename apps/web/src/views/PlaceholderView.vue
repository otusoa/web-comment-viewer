<script setup lang="ts">
import XpButton from '../components/xp/XpButton.vue'
import XpWindow from '../components/xp/XpWindow.vue'

defineProps<{ title: string }>()
</script>

<template>
  <main class="desktop">
    <XpWindow :title="title" closable @close="$router.push('/')">
      <p>このページは準備中です。</p>
      <img src="" alt="">
      <div class="window-actions">
        <XpButton @click="$router.push('/')">トップに戻る</XpButton>
      </div>
    </XpWindow>
  </main>
</template>
