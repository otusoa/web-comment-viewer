<script setup lang="ts">
import PresenterPlayer from '../../../components/PresenterPlayer.vue'
const emit = defineEmits<{ reauth: []; closed: []; kicked: [] }>()
</script>

<template>
  <PresenterPlayer @reauth="emit('reauth')" @closed="emit('closed')" @kicked="emit('kicked')" />
</template>
