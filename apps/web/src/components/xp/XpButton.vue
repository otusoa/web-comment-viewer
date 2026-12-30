<script setup lang="ts">
withDefaults(defineProps<{
  type?: 'button' | 'submit' | 'reset'
  iconTone?: 'success' | 'danger' | 'warning' | 'muted'
  iconEnd?: boolean
  primary?: boolean
  size?: 'small'
}>(), { type: 'button' })
</script>

<template>
  <button :type="type" :class="{ illustrated: $slots.icon, primary, small: size === 'small' }">
    <span v-if="$slots.icon" class="ui-icon button-icon"
      :class="[iconTone && `icon-${iconTone}`, { 'icon-end': iconEnd }]" aria-hidden="true">
      <slot name="icon" />
    </span>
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
.button-icon { --icon-size: var(--button-icon-size, var(--icon-control)); }
.ui-icon :deep(svg) { display: block; width: 100%; height: 100%; }
.icon-end { order: 1; }
.illustrated:disabled .ui-icon { color: inherit; }
button.primary:enabled {
  background: var(--xp-taskbar);
  border-color: #003996;
  color: white;
  font-weight: bold;
  text-shadow: 0 1px #103b80;
  padding-inline: 1rem;
}
.primary:enabled .ui-icon { color: inherit; }
button.primary:enabled:hover { box-shadow: inset 0 0 0 2px #ffc35c; }
button.primary:enabled:active { background: #10449a; }
button.primary:focus-visible { outline: 1px dotted white; outline-offset: -4px; }

button.small {
  min-width: 44px;
  min-height: 26px;
  padding: 2px 6px;
  --button-icon-size: var(--icon-inline);
}

@media (pointer: coarse) {
  button.small { min-height: 44px; }
}
</style>
