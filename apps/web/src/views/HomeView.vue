<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { HealthResponse } from 'shared'

const status = ref('接続確認中…')

onMounted(async () => {
  try {
    const response = await fetch('/api/health')
    const health: HealthResponse = await response.json()
    if (!response.ok || health.status !== 'ok') throw new Error()
    status.value = '接続済み'
  } catch {
    status.value = '接続できませんでした'
  }
})
</script>

<template>
  <main>
    <h1>CP-LT</h1>
    <p role="status">API {{ status }}</p>
  </main>
</template>

<style scoped lang="scss">
main {
  margin: 3rem auto;
  max-width: 40rem;
  font-family: sans-serif;
}
</style>
