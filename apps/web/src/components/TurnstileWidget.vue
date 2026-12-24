<script setup lang="ts">
import { useTurnstile } from '../composables/useTurnstile'
import XpStatusBar from './xp/XpStatusBar.vue'
import XpButton from './xp/XpButton.vue'

const props = defineProps<{ action: 'admin_login' | 'cohost_login' | 'room_entry' | 'capture_test' }>()
const emit = defineEmits<{ token: [value: string | null] }>()
const { element, message, failed, retry } = useTurnstile(props.action, token => emit('token', token))
</script>

<template>
  <div ref="element" />
  <XpStatusBar v-if="message">
    <div class="status">
      <span v-if="message === 'セキュリティチェックが完了しました。'" role="status"> <span
          class="withicons-suite--circle-check-big"></span>
      </span>
      <span v-if="message" role="status"> {{ message }}</span>
    </div>
    <template v-if="failed" #detail>
      <XpButton @click="retry">再試行</XpButton>
    </template>
  </XpStatusBar>
</template>

<style lang="scss" scoped>
.status {
  display: flex;
  gap: 0.75rem;
  align-items: center;
}
</style>
