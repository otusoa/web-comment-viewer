<script setup lang="ts">
import IconKey from '~icons/fluent/key-24-regular'
import IconWarning from '~icons/fluent/warning-24-regular'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import XpButton from './xp/XpButton.vue'
import XpDialog from './xp/XpDialog.vue'
import XpTextBox from './xp/XpTextBox.vue'
import { useVenueStatus } from '../composables/useVenueStatus'

const props = defineProps<{ busy: boolean; ready: boolean; error: string; blockedUntil: number; reauth: boolean; automaticEntry: boolean }>()
const emit = defineEmits<{ submit: [pin?: string]; cancel: [] }>()
const { status } = useVenueStatus()
const pin = ref('')
const acknowledged = ref(false)
watch(() => props.blockedUntil, () => { acknowledged.value = false })
const now = ref(Date.now())
const remaining = computed(() => Math.max(0, Math.ceil((props.blockedUntil - now.value) / 1000)))
const timer = window.setInterval(() => { now.value = Date.now() }, 1000)
onBeforeUnmount(() => window.clearInterval(timer))
const valid = computed(() => /^[0-9]{6}$/.test(pin.value))

watch([status, () => props.busy], ([state, busy]) => {
  if (!busy && state && (!state.isOpen || !state.pinEnabled)) emit('submit')
})

function submit() {
  if (props.busy || !props.ready || remaining.value || !valid.value) return
  emit('submit', pin.value)
  pin.value = ''
}
</script>

<template>
  <XpDialog v-if="remaining && !acknowledged" title="警告" @close="acknowledged = true">
    <p role="alert"><IconWarning class="ui-icon icon-heading icon-warning" aria-hidden="true" /> PINの試行回数が上限に達しています。</p>
    <p>あと{{ remaining }}秒で再試行できます。</p>
  </XpDialog>
  <XpDialog v-else :title="reauth ? '発表場への再入場' : '発表場への入場'" @close="emit('cancel')">
    <p v-if="reauth">入場権限が失効しました。現在のPINを入力してください。</p>
    <form id="venue-entry" @submit.prevent="submit">
      <p v-if="automaticEntry && !remaining" role="status">招待リンクから入場しています…</p>
      <XpTextBox v-else v-model="pin" label="入場用PIN（半角数字6桁）" inputmode="numeric" autocomplete="one-time-code" maxlength="6"
        autofocus required :readonly="busy || remaining > 0" />
      <p v-if="remaining" role="status">あと{{ remaining }}秒で再試行できます。</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <slot v-if="!remaining" />
    </form>
    <template #actions>
      <div class="window-actions">
        <XpButton v-if="!automaticEntry || remaining" type="submit" form="venue-entry" :disabled="busy || !ready || !valid || remaining > 0">
          <template #icon><IconKey /></template>
          {{ busy ? '確認中…' : '入場する' }}
        </XpButton>
        <XpButton @click="emit('cancel')">キャンセル</XpButton>
      </div>
    </template>
  </XpDialog>
</template>

<style scoped>
form :deep(input) {
  height: 2.5rem;
  font-size: 1.4rem;
  text-align: center;
  letter-spacing: .3em;
}

[role="alert"] {
  color: var(--xp-error);
}
</style>
