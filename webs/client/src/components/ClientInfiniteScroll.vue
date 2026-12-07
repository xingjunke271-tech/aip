<script setup lang="ts">
import { clientText as ct } from '../locales/client';

import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue';

const props = defineProps<{ load: () => Promise<unknown>; finished?: boolean; disabled?: boolean }>();
const emit = defineEmits<{ error: [cause: unknown] }>();
const marker = ref<HTMLElement>();
const loading = ref(false);
const failed = ref(false);
let observer: IntersectionObserver | undefined;

// 重新检查末尾是否可见，容器未填满时继续加载。
function refresh() {
  const target = marker.value;
  if (!observer || !target) return;
  observer.unobserve(target);
  if (!props.finished && !props.disabled && !failed.value) observer.observe(target);
}

// 串行加载下一批，失败时保留手动重试入口。
async function loadMore() {
  if (props.finished || props.disabled || loading.value) return;
  loading.value = true;
  failed.value = false;
  try {
    await props.load();
  } catch (error) {
    failed.value = true;
    emit('error', error);
  } finally {
    loading.value = false;
    await nextTick();
    refresh();
  }
}

onMounted(() => {
  if (typeof IntersectionObserver === 'undefined') return;
  observer = new IntersectionObserver(entries => {
    if (!failed.value && entries.some(entry => entry.isIntersecting)) void loadMore();
  }, { rootMargin: '0px 0px 80px' });
  refresh();
});
watch(() => [props.finished, props.disabled], refresh, { flush: 'post' });
onUnmounted(() => { observer?.disconnect(); observer = undefined; });
</script>

<template>
  <div>
    <slot />
    <div ref="marker" class="load-more">
      <span v-if="loading" role="status">{{ ct('正在加载…') }}</span>
      <span v-else-if="finished" role="status">{{ ct('已经到底了') }}</span>
      <button v-else type="button" class="ui-button ui-button-text" :disabled="disabled" @click="loadMore">
        {{ failed ? ct('加载失败，点击重试') : ct('加载更多') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.load-more { display: flex; justify-content: center; align-items: center; min-height: 44px; color: var(--muted); font-size: 14px; }
</style>
