<script setup lang="ts">
import XpTitleBar from './XpTitleBar.vue'

defineProps<{ title: string; closable?: boolean }>()
defineEmits<{ close: [] }>()
</script>

<template>
  <section class="window" :aria-label="title">
    <XpTitleBar :title="title" :closable="closable" @close="$emit('close')">
      <template v-if="$slots.controls" #controls><slot name="controls" /></template>
    </XpTitleBar>
    <div class="window-body"><slot /></div>
    <slot name="status" />
  </section>
</template>
