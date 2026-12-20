<script setup lang="ts">
import XpButton from './XpButton.vue'

defineProps<{ title: string; closable?: boolean }>()
defineEmits<{ close: [] }>()
</script>

<template>
  <header class="title-bar">
    <div class="title-bar-text">{{ title }}</div>
    <div v-if="closable || $slots.controls" class="title-bar-controls">
      <slot name="controls" />
      <XpButton v-if="closable" aria-label="Close" title="閉じる" @click="$emit('close')" />
    </div>
  </header>
</template>
