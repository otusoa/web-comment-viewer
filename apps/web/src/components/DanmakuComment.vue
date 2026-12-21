<script setup lang="ts">
import { onMounted, ref } from 'vue'

const props = defineProps<{ text: string; minDuration?: number }>()
const emit = defineEmits<{ end: [] }>()

const element = ref<HTMLElement>()
const position = Math.random()
const pixelsPerSecond = 250

onMounted(() => {
  const comment = element.value
  if (!comment) return

  // 小窓では短いコメントも読めるように最低表示時間を設ける。
  const width = comment.parentElement?.clientWidth ?? comment.ownerDocument.documentElement.clientWidth
  const distance = width + comment.offsetWidth
  // 計測時に再生時間が未設定のまま animationend が発生するのを防ぐ。
  comment.style.animationDuration = `${Math.max(props.minDuration ?? 0, distance / pixelsPerSecond)}s`
  comment.classList.add('running')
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
  -webkit-text-stroke: var(--danmaku-stroke, 4px) var(--danmaku-outline);
  paint-order: stroke fill;
  visibility: hidden;
}

.danmaku.running {
  visibility: visible;
  animation-name: fly-across;
  animation-timing-function: linear;
  animation-fill-mode: both;
}

@keyframes fly-across {
  from { transform: translateX(var(--danmaku-travel, 100vw)); }
  to { transform: translateX(-100%); }
}
</style>
