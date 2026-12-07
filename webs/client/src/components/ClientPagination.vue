<script setup lang="ts">
import { clientText as ct } from '../locales/client';

import { computed } from 'vue';
import UiIcon from './UiIcon.vue';
const props = defineProps<{ totalPages: number }>();
const page = defineModel<number>({ required: true });
const total = computed(() => Math.max(1, Math.floor(props.totalPages)));
const current = computed(() => Math.max(1, Math.min(total.value, page.value)));

// 在可用的页码范围内翻页。
function go(step: number) {
  const target = current.value + step;
  if (target >= 1 && target <= total.value) page.value = target;
}
</script>

<template>
  <nav class="ui-row pagination" :aria-label="ct('分页')">
    <button type="button" class="ui-button ui-button-icon" :aria-label="ct('上一页')" :disabled="current <= 1" @click="go(-1)"><UiIcon name="chevron-left" :size="17" /></button>
    <span aria-live="polite">{{ ct('第 {0} 页，共 {1} 页',current,total) }}</span>
    <button type="button" class="ui-button ui-button-icon" :aria-label="ct('下一页')" :disabled="current >= total" @click="go(1)"><UiIcon name="chevron-right" :size="17" /></button>
  </nav>
</template>

<style scoped>
.pagination { justify-content: flex-end; }
</style>
