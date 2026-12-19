<script setup lang="ts">
import { useId } from 'vue'

defineOptions({ inheritAttrs: false })
defineProps<{ label: string; multiline?: boolean; id?: string; type?: 'text' | 'password' }>()
const value = defineModel<string>({ required: true })
const inputId = useId()
</script>

<template>
  <div class="field-row-stacked">
    <label :for="id ?? inputId">{{ label }}</label>
    <textarea v-if="multiline" :id="id ?? inputId" v-model="value" v-bind="$attrs"></textarea>
    <input v-else :id="id ?? inputId" v-model="value" :type="type ?? 'text'" v-bind="$attrs" />
  </div>
</template>
