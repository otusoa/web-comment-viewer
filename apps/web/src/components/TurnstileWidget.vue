<script setup lang="ts">
import IconCheck from '~icons/fluent/checkmark-circle-24-regular'
import { useTurnstile } from '../composables/useTurnstile'
import XpStatusBar from './xp/XpStatusBar.vue'
import XpButton from './xp/XpButton.vue'

const props = defineProps<{ action: 'admin_login' | 'cohost_login' | 'room_entry' | 'capture_test' | 'operator_register' | 'operator_reset' }>()
const emit = defineEmits<{ token: [value: string | null] }>()
const { element, message, failed, checking, retry } = useTurnstile(props.action, token => emit('token', token))
</script>

<template>
  <div ref="element" />
  <XpStatusBar v-if="message">
    <div>
      <IconCheck v-if="message === 'セキュリティチェックが完了しました。'"
        class="ui-icon icon-success" aria-hidden="true" />
      <div class="status-content">
        <span role="status">{{ message }}</span>
        <div v-if="checking">
          <progress aria-label="セキュリティチェック中" />
        </div>
      </div>
    </div>
    <template v-if="failed" #detail>
      <XpButton @click="retry">再試行</XpButton>
    </template>
  </XpStatusBar>
</template>

<style lang="scss" scoped>
.status-content {
  min-width: 0;
  width: 100%;
}

progress {
  width: 100%;
}
</style>
