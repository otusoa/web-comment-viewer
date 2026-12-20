<template>
  <div class="status-bar" role="status">
    <div class="status-bar-field"><slot /></div>
    <div v-if="$slots.detail" class="status-bar-field detail"><slot name="detail" /></div>
  </div>
</template>

<style scoped>
.detail {
  flex: none;
  align-self: center;
  white-space: nowrap;
}
</style>
