<script setup lang="ts">
import { useId } from 'vue'

defineOptions({ inheritAttrs: false })
defineProps<{ label: string; multiline?: boolean; id?: string; type?: 'text' | 'password' }>()
const value = defineModel<string>({ required: true })
const inputId = useId()

function updateMultiline(event: Event) {
  // 日本語の変換中も親の v-model に入力内容を反映する。
  if (event.currentTarget instanceof HTMLTextAreaElement) value.value = event.currentTarget.value
}
</script>

<template>
  <div class="field-row-stacked">
    <label :for="id ?? inputId">{{ label }}</label>
    <textarea v-if="multiline" :id="id ?? inputId" :value="value" v-bind="$attrs" @input="updateMultiline"></textarea>
    <input v-else :id="id ?? inputId" v-model="value" :type="type ?? 'text'" v-bind="$attrs" />
  </div>
</template>
