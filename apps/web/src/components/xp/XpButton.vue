<script lang="ts">
const icons = {
  next: 'M4 12h16m-7-7 7 7-7 7',
  back: 'M20 12H4m7-7-7 7 7 7',
  skip: 'M5 5l10 7-10 7zM19 5v14',
  done: 'M4 12l5 5L20 6',
  screen: 'M3 4h18v13H3zM12 17v4m-5 0h10',
  pip: 'M3 4h18v16H3zM11 11h7v6h-7z',
  expand: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  shrink: 'M9 3v6H3m18 0h-6V3m0 18v-6h6M3 15h6v6',
  settings: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 4h4v6H7zM13 14h4v6h-4z',
  guide: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  comment: 'M3 4h18v13H10l-5 4v-4H3zM7 9h10M7 13h6',
  play: 'M6 4l13 8-13 8z',
  stop: 'M5 5h14v14H5z',
  copy: 'M8 8h12v13H8zM4 16V3h11',
}
</script>

<script setup lang="ts">
withDefaults(defineProps<{
  type?: 'button' | 'submit' | 'reset'
  icon?: keyof typeof icons
  primary?: boolean
}>(), { type: 'button' })
</script>

<template>
  <button :type="type" :class="{ illustrated: icon, primary }">
    <svg v-if="icon" :class="icon" aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"
      fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path :d="icons[icon]" />
    </svg>
    <slot />
  </button>
</template>

<style scoped>
.illustrated {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  padding: 5px 9px;
}
svg { flex: none; color: var(--xp-accent); }
.play, .done { color: var(--xp-success); }
.stop { color: var(--xp-error); }
.play, .stop { fill: currentColor; }
.next { order: 1; }
.illustrated:disabled svg { color: inherit; }
button.primary:enabled {
  background: var(--xp-taskbar);
  border-color: #003996;
  color: white;
  font-weight: bold;
  text-shadow: 0 1px #103b80;
  padding-inline: 1rem;
}
.primary:enabled svg { color: inherit; }
button.primary:enabled:hover { box-shadow: inset 0 0 0 2px #ffc35c; }
button.primary:enabled:active { background: #10449a; }
button.primary:focus-visible { outline: 1px dotted white; outline-offset: -4px; }
</style>
