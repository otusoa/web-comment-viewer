<script setup lang="ts">
defineProps<{ legend?: string }>()
</script>

<template>
  <fieldset>
    <legend v-if="legend">{{ legend }}</legend>
    <slot />
  </fieldset>
</template>
