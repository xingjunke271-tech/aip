<script setup lang="ts">
import { nextTick, useId } from 'vue';
const props = defineProps<{ options: readonly { value: string; label: string }[]; label: string }>();
const active = defineModel<string>({ required: true });
const group = useId();

// 使用方向键、Home 和 End 切换并聚焦选项卡。
async function navigate(event: KeyboardEvent, index: number) {
  const count = props.options.length;
  const target = event.key === 'Home' ? 0 : event.key === 'End' ? count - 1
    : event.key === 'ArrowRight' ? (index + 1) % count : event.key === 'ArrowLeft' ? (index + count - 1) % count : -1;
  const next = props.options[target];
  if (!next) return;
  event.preventDefault();
  active.value = next.value;
  await nextTick();
  document.getElementById(`${group}-${next.value}`)?.focus();
}
</script>

<template>
  <div class="ui-tabs">
    <div class="ui-row tab-list" role="tablist" :aria-label="label">
      <button v-for="(option, index) in options" :id="`${group}-${option.value}`" :key="option.value" type="button"
        class="ui-button" role="tab" :aria-selected="active === option.value" :aria-controls="`${group}-panel-${option.value}`"
        :tabindex="active === option.value ? 0 : -1" @click="active = option.value" @keydown="navigate($event, index)">{{ option.label }}</button>
    </div>
    <div v-for="option in options" :id="`${group}-panel-${option.value}`" v-show="active === option.value" :key="option.value"
      class="tab-panel" role="tabpanel" :aria-labelledby="`${group}-${option.value}`" tabindex="0"><slot v-if="active === option.value" :value="option.value" /></div>
  </div>
</template>

<style scoped>
.tab-list { padding: 0 0 10px; border-bottom: 1px solid var(--border); }
.tab-list [aria-selected=true] { border-color: var(--purple); color: var(--purple); }
.tab-panel { padding-top: 12px; }
</style>
