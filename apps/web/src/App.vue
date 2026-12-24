<script setup lang="ts">
import { onErrorCaptured, ref, type Ref } from 'vue'
import { RouterView } from 'vue-router'
import ErrorPage from './components/ErrorPage.vue'

defineProps<{ status?: number; navigationFailed: Ref<boolean> }>()
const renderFailed = ref(false)

onErrorCaptured((error, _instance, info) => {
  // Vueの本番ビルドではsetupとrenderのエラー情報が短縮URLになる。
  if (info !== 'setup function' && info !== 'render function' && !info.endsWith('#runtime-0') && !info.endsWith('#runtime-1')) return
  console.error(error)
  renderFailed.value = true
  return false
})
</script>

<template>
  <ErrorPage v-if="status || navigationFailed.value || renderFailed" :status="status" />
  <RouterView v-else />
</template>
