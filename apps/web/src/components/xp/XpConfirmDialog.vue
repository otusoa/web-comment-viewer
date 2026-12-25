<!--
  使い方：親で const showConfirm = ref(false) を用意し、確認したいときに true にします。

  <XpConfirmDialog
    v-if="showConfirm"
    title="保存の確認"
    confirm-label="保存する"
    cancel-label="戻る"
    @confirm="showConfirm = false; save()"
    @cancel="showConfirm = false"
  >
    <p>変更を保存しますか？</p>
  </XpConfirmDialog>

  本文はデフォルトスロットに渡します。表示の終了は親側で行います。
  × ボタンと Esc キーもキャンセル扱いです。
-->
<script setup lang="ts">
import XpButton from './XpButton.vue'
import XpDialog from './XpDialog.vue'

withDefaults(defineProps<{
  title: string
  confirmLabel?: string
  cancelLabel?: string
  confirmDisabled?: boolean
}>(), {
  confirmLabel: 'OK',
  cancelLabel: 'キャンセル',
})

defineEmits<{ confirm: []; cancel: [] }>()
</script>

<template>
  <XpDialog :title="title" @close="$emit('cancel')">
    <slot />
    <template #actions>
      <div class="window-actions">
        <XpButton :disabled="confirmDisabled" @click="$emit('confirm')">{{ confirmLabel }}</XpButton>
        <XpButton autofocus @click="$emit('cancel')">{{ cancelLabel }}</XpButton>
      </div>
    </template>
  </XpDialog>
</template>
