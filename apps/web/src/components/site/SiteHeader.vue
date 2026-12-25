<script setup lang="ts">
import { useUserRole } from '../../composables/useUserRole'

const { role, roleLabel } = useUserRole()
</script>

<template>
  <header class="site-header">
    <nav aria-label="ヘッダー">
      <RouterLink to="/" class="brand">発表場</RouterLink>
      <div class="role-area">
        <span class="role-badge" :data-role="role">
          現在のロール: <strong>{{ roleLabel }}</strong>
        </span>
      </div>
    </nav>
  </header>
</template>

<style scoped lang="scss">
.site-header {
  background: var(--xp-taskbar);
  box-shadow: inset 0 -1px #00247866, inset 0 1px #ffffff80;
  padding: 4px var(--xp-space);
}

nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.brand {
  padding: 0.35rem 1rem;
  border-radius: 3px;
  background: #ffffff16;
  box-shadow: inset 1px 1px #ffffff55, inset -1px -1px #003486aa;
  color: white;
  font-weight: bold;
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

.role-area {
  display: flex;
  align-items: center;
}

.role-badge {
  padding: 0.3rem 0.85rem;
  border-radius: 3px;
  background: #00247855;
  box-shadow: inset 1px 1px #001a5788, inset -1px -1px #ffffff44;
  color: white;
  font-size: 0.9rem;
  text-shadow: 1px 1px #003486;
}
</style>
