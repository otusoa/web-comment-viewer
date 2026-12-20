<script setup lang="ts">
import { onMounted, ref } from 'vue'
import XpButton from './XpButton.vue'
import XpWindow from './XpWindow.vue'

defineProps<{ title: string; confirmLabel?: string }>()
defineEmits<{ close: [] }>()

const dialog = ref<HTMLDialogElement>()
onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog ref="dialog" :aria-label="title" @close="$emit('close')">
    <XpWindow :title="title" closable @close="dialog?.close()">
      <slot />
      <div class="dialog-actions">
        <slot name="actions">
          <XpButton autofocus @click="dialog?.close()">{{ confirmLabel ?? 'OK' }}</XpButton>
        </slot>
      </div>
    </XpWindow>
  </dialog>
</template>

<style scoped>
dialog {
  border: 0;
  padding: 0;
  width: min(23rem, 100% - 2rem);
  background: transparent;
}

.dialog-actions {
  margin-top: var(--xp-space);
  text-align: center;
}
</style>
