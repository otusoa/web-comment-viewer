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
  const distance = window.innerWidth + comment.offsetWidth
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

<style scoped lang="scss">
.danmaku {
  position: absolute;
  z-index: 1;
  top: calc(2.5rem + var(--position) * max(0px, 100% - 2.5rem - 1.2em));
  left: 0;
  width: max-content;
  padding-inline: 0.1em;
  pointer-events: none;
  white-space: nowrap;
  color: var(--danmaku-color);
  font-size: var(--danmaku-size);
  font-weight: 700;
  line-height: 1.2;
  -webkit-text-stroke: 4px var(--danmaku-outline);
  paint-order: stroke fill;
  animation: scroll-left linear both;
}

@keyframes scroll-left {
  from {
    transform: translateX(100vw);
  }

  to {
    transform: translateX(-100%);
  }
}
</style>
