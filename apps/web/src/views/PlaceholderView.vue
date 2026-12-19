<script setup lang="ts">
defineProps<{ title: string }>()
</script>

<template>
  <main class="panel">
    <h1>{{ title }}</h1>
    <p>このページは準備中です。</p>
    <RouterLink to="/">トップに戻る</RouterLink>
  </main>
</template>
