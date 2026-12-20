<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import XpWindow from '../../components/xp/XpWindow.vue'
import XpTextBox from '../../components/xp/XpTextBox.vue'
import XpButton from '../../components/xp/XpButton.vue'
import XpStatusBar from '../../components/xp/XpStatusBar.vue'
import type { LicenseData } from '../../../scripts/generate-licenses'
import { useHead } from '@unhead/vue'

useHead({
  title: 'ライセンス',
})

const data = shallowRef<LicenseData>()
const query = ref('')
const error = ref(false)
const controller = new AbortController()
const results = computed(() => {
  const key = query.value.trim().toLowerCase()
  return data.value?.packages.filter(pkg =>
    [pkg.name, pkg.version, pkg.license].some(value => value.toLowerCase().includes(key))
  ) ?? []
})

async function load() {
  error.value = false
  try {
    const response = await fetch('/licenses.json', { cache: 'no-cache', signal: controller.signal })
    if (!response.ok) throw new Error()
    data.value = await response.json()
  } catch {
    if (!controller.signal.aborted) error.value = true
  }
}
onMounted(load)
onBeforeUnmount(() => controller.abort())
</script>

<template>
  <main class="desktop">
    <XpWindow title="ライセンス" closable @close="$router.push('/')">
      <template v-if="data">
        <fieldset>
          <legend>LT だんまくん 本体</legend>
          <span v-if="data.app.license">{{ data.app.license }}</span>
          <span v-else-if="!data.app.notices.length">ライセンス未指定</span>
          <p>本ソフトウェアはMIT Licenseのもとで公開されています。著作権表示と許諾条件・免責事項は以下の本文をご確認ください。</p>
          <details v-for="file in data.app.notices" :key="file.name">
            <summary>{{ file.name }}</summary>
            <pre>{{ file.text }}</pre>
          </details>
        </fieldset>
        <XpTextBox v-model="query" label="外部ライブラリを検索" placeholder="パッケージ名・バージョン・ライセンス" />
        <section class="packages" aria-label="外部ライブラリ" tabindex="0">
          <p v-if="!results.length">該当するライブラリはありません。</p>
          <details v-for="pkg in results" :key="pkg.name + '@' + pkg.version">
            <summary>
              <strong>{{ pkg.name }}</strong> {{ pkg.version }}
              <span>{{ pkg.license }}</span>
            </summary>
            <a :href="pkg.url" target="_blank" rel="noopener noreferrer">配布元を開く</a>
            <p v-if="!pkg.notices.length">ライセンス本文は配布元をご確認ください。</p>
            <template v-for="file in pkg.notices" :key="file.name">
              <p v-if="pkg.notices.length > 1">{{ file.name }}</p>
              <pre>{{ file.text }}</pre>
            </template>
          </details>
        </section>
      </template>
      <div v-else-if="error" role="alert">
        <p>ライセンス一覧を読み込めませんでした。</p>
        <XpButton @click="load">再試行</XpButton>
      </div>
      <p v-else role="status">ライセンスを読み込んでいます…</p>
      <div class="window-actions">
        <XpButton @click="$router.push('/')">トップに戻る</XpButton>
      </div>
      <template v-if="data" #status>
        <XpStatusBar><span role="status">{{ results.length }} / {{ data.packages.length }} 件</span></XpStatusBar>
      </template>
    </XpWindow>
  </main>
</template>

<style scoped>
.desktop {
  --xp-window-width: 46rem;
  grid-template-columns: minmax(0, 1fr);
}

fieldset {
  margin-bottom: var(--xp-space);
  min-width: 0;
}

.packages {
  height: clamp(12rem, 48dvh, 32rem);
  margin-top: .75rem;
  overflow: auto;
  background: white;
  border: 2px inset;
}

details {
  padding: .55rem .75rem;
  overflow-wrap: anywhere;
  border-bottom: 1px solid #ddd;

  a {
    display: inline-block;
    margin-bottom: 0.6rem;
  }
}

summary {
  cursor: pointer;
}

summary span {
  margin-left: .5rem;
  color: var(--xp-accent);
}

details[open] summary {
  margin-bottom: .6rem;
}

pre {
  white-space: pre-wrap;
  font: inherit;
}
</style>
