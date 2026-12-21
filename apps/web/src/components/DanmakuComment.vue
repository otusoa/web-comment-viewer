<script setup lang="ts">
import { onMounted, ref } from 'vue'

defineProps<{ text: string }>()
const emit = defineEmits<{ end: [] }>()

const element = ref<HTMLElement>()
const position = Math.random()
const pixelsPerSecond = 250

onMounted(() => {
  const comment = element.value
  if (!comment) return

  // 長いコメントも末尾まで同じ速度で流す。
  const distance = comment.ownerDocument.documentElement.clientWidth + comment.offsetWidth
  comment.style.animationDuration = `${distance / pixelsPerSecond}s`
})
</script>

<template>
  <span
    ref="element"
    class="danmaku"
    :style="{ '--position': position }"
    @animationend="emit('end')"
  >{{ text }}</span>
</template>

<style scoped>
.danmaku {
  position: absolute;
  inset-inline-start: 0;
  top: calc(var(--position) * max(0px, 100% - 1.2em));
  z-index: 1;
  pointer-events: none;
  white-space: nowrap;
  width: max-content;
  padding-inline: 0.1em;
  font: bold var(--danmaku-size) / 1.2 var(--danmaku-font);
  color: var(--danmaku-color);
  -webkit-text-stroke: 4px var(--danmaku-outline);
  paint-order: stroke fill;
  animation: fly-across linear both;
}

@keyframes fly-across {
  from { transform: translateX(100vw); }
  to { transform: translateX(-100%); }
}
</style>
