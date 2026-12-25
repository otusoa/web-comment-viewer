<script setup lang="ts">
import { computed, onErrorCaptured, ref, type Ref } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import ErrorPage from './components/ErrorPage.vue'
import SiteFooter from './components/site/SiteFooter.vue'
import SiteHeader from './components/site/SiteHeader.vue'

defineProps<{ status?: number; navigationFailed: Ref<boolean> }>()
const renderFailed = ref(false)
const route = useRoute()

const CHROMELESS_PATHS = new Set(['/rooms/1/player', '/rooms/1/post'])
const showChrome = computed(() => !CHROMELESS_PATHS.has(route.path))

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
  <div v-else-if="showChrome" class="site-shell">
    <SiteHeader />
    <div class="site-main">
      <RouterView />
    </div>
    <SiteFooter />
  </div>
  <RouterView v-else />
</template>

<style scoped lang="scss">
.site-shell {
  display: grid;
  grid-template-rows: auto 1fr auto;
  min-height: 100dvh;
}

.site-main {
  display: grid;
}

.site-main :deep(.desktop) {
  min-height: auto;
}
</style>
