<!--
  使い方：active は ref('general')。各タブの id に対応する名前付きスロットを用意する。
  <XpTabs v-model="active" label="設定" :tabs="[{ id: 'general', label: '全般' }, { id: 'status', label: '状態' }]">
    <template #general>設定内容</template>
    <template #status>接続状況</template>
  </XpTabs>
  非表示のパネルも残すため、タブを切り替えても入力内容は保持される。
-->
<script setup lang="ts">
import { computed, useId } from 'vue'

const props = defineProps<{
  tabs: readonly { id: string; label: string }[]
  label: string
}>()
const selected = defineModel<string>({ required: true })
const prefix = useId()
const active = computed(() => props.tabs.find(t => t.id === selected.value) ?? props.tabs[0])

function navigate(event: KeyboardEvent, index: number) {
  const count = props.tabs.length
  let next: number
  switch (event.key) {
    case 'ArrowLeft': next = (index + count - 1) % count; break
    case 'ArrowRight': next = (index + 1) % count; break
    case 'Home': next = 0; break
    case 'End': next = count - 1; break
    default: return
  }
  event.preventDefault()
  selected.value = props.tabs[next].id
  document.getElementById(`${prefix}-tab-${next}`)?.focus()
}
</script>

<template>
  <div class="xp-tabs">
    <menu role="tablist" :aria-label="label">
      <button
        v-for="(tab, index) in tabs" :id="`${prefix}-tab-${index}`" :key="tab.id"
        type="button" role="tab" :aria-selected="tab === active"
        :aria-controls="`${prefix}-panel-${index}`" :tabindex="tab === active ? 0 : -1"
        @click="selected = tab.id" @keydown="navigate($event, index)"
      >
        <span v-if="$slots[`icon-${tab.id}`]" class="ui-icon icon-control tab-icon" aria-hidden="true">
          <slot :name="`icon-${tab.id}`" />
        </span>
        {{ tab.label }}
      </button>
    </menu>
    <section
      v-for="(tab, index) in tabs" :id="`${prefix}-panel-${index}`" :key="tab.id"
      role="tabpanel" :aria-labelledby="`${prefix}-tab-${index}`" :hidden="tab !== active" tabindex="0"
    >
      <slot :name="tab.id" />
    </section>
  </div>
</template>

<style scoped lang="scss">
menu[role="tablist"] {
  overflow-x: auto;
  padding-top: 3px;
  button {
    flex-shrink: 0;
    white-space: nowrap;
    font: inherit;
  }
}
[role="tabpanel"] {
  padding: var(--xp-space);
  overflow-wrap: anywhere;
}
.tab-icon {
  display: inline-flex;
  margin-inline-end: 0.15rem;
  svg { width: 100%; height: 100%; }
}
</style>
