<script setup lang="ts">
import IconDocument from '~icons/fluent/document-24-regular'
import IconGuide from '~icons/fluent/book-open-24-regular'
import IconKey from '~icons/fluent/key-24-regular'
import IconShield from '~icons/fluent/shield-24-regular'
</script>

<template>
  <footer class="taskbar">
    <nav aria-label="フッター">
      <RouterLink to="/pub/license"><IconDocument class="ui-icon icon-control" aria-hidden="true" /> ライセンス</RouterLink>
      <RouterLink to="/pub/how"><IconGuide class="ui-icon icon-control" aria-hidden="true" /> 使い方・アプリ詳細</RouterLink>
      <RouterLink to="/admin"><IconKey class="ui-icon icon-control" aria-hidden="true" /> 管理者・共同ホストログイン</RouterLink>
      <a href="https://outline-wiki.pitamai.com/s/57222990-d5e0-4d6e-bdb1-7e7ceafcad83/doc/li-yong-gui-yue-LcNkEOHtmX" target="_blank"
        rel="noopener noreferrer"><IconDocument class="ui-icon icon-control" aria-hidden="true" /> 利用規約</a>
      <a href="https://outline-wiki.pitamai.com/s/61d33545-e7d8-4a2f-9607-4a5b3e6e9660" target="_blank"
        rel="noopener noreferrer"><IconShield class="ui-icon icon-control" aria-hidden="true" /> プライバシーポリシー</a>
    </nav>
  </footer>
</template>

<style scoped lang="scss">
.taskbar {
  background: var(--xp-taskbar);
  box-shadow: inset 0 1px #ffffff80, inset 0 -2px #00247866;
  padding: 4px var(--xp-space) calc(4px + env(safe-area-inset-bottom));
}

nav {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
}

a {
  --icon-color: currentColor;
  padding: 0.35rem 1rem;
  border-radius: 3px;
  background: #ffffff16;
  box-shadow: inset 1px 1px #ffffff55, inset -1px -1px #003486aa;
  color: white;
  text-decoration: none;
  text-shadow: 1px 1px #003486;

  &:hover,
  &:focus-visible {
    background: #ffffff38;
    text-decoration: underline;
  }

  &:active {
    background: #00348688;
    box-shadow: inset 1px 1px 3px #002478;
  }
}
</style>
