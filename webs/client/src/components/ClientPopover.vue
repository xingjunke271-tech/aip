<script setup lang="ts">
import { nextTick, onDeactivated, ref, useId, watch } from 'vue';

const props = defineProps<{ anchor?: HTMLElement; title: string; busy?: boolean }>();
const open = defineModel<boolean>({ required: true });
const panel = ref<HTMLElement>();
const body = ref<HTMLElement>();
const content = ref<HTMLElement>();
const titleId = useId();

onDeactivated(() => { open.value = false; });

// 优先在按钮上方显示，空间不足时翻转并限制在视口内。
function position() {
  const anchor = props.anchor;
  const node = panel.value;
  const content = body.value;
  if (!anchor || !node || !content) return;

  const rect = anchor.getBoundingClientRect();
  const dialog = anchor.closest('.ui-dialog-panel')?.getBoundingClientRect();
  const gutter = 12;
  const gap = 9;
  const leftEdge = Math.max(gutter, (dialog?.left ?? 0) + gutter);
  const rightEdge = Math.min(document.documentElement.clientWidth - gutter, (dialog?.right ?? Infinity) - gutter);
  const width = Math.min(296, rightEdge - leftEdge);
  if (width <= 0) return;

  const center = (rect.left + rect.right) / 2;
  const left = Math.max(leftEdge, Math.min(center - width / 2, rightEdge - width));
  node.style.width = `${width}px`;
  node.style.left = `${left}px`;
  node.style.setProperty('--popover-arrow', `${Math.max(16, Math.min(center - left, width - 16))}px`);

  const availableAbove = rect.top - gap - gutter;
  const availableBelow = document.documentElement.clientHeight - rect.bottom - gap - gutter;
  const fullHeight = content.scrollHeight + 2;
  const above = fullHeight <= availableAbove || availableAbove >= availableBelow;
  const height = Math.min(fullHeight, Math.max(0, above ? availableAbove : availableBelow));
  node.dataset.placement = above ? 'above' : 'below';
  content.style.maxHeight = `${height}px`;
  node.style.top = `${above ? rect.top - gap - height : rect.bottom + gap}px`;
}

watch([open, () => props.anchor], ([visible, trigger], _, cleanup) => {
  if (!visible || !trigger) return;

  const outside = (event: MouseEvent) => {
    const target = event.target;
    if (props.busy || !(target instanceof Node) || trigger.contains(target) || panel.value?.contains(target)) return;
    open.value = false;
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    // 先处理气泡的 Escape，避免同时关掉外层弹窗。
    event.preventDefault();
    event.stopPropagation();
    if (!props.busy) open.value = false;
  };
  document.addEventListener('click', outside, true);
  document.addEventListener('keydown', escape, true);
  window.addEventListener('resize', position);
  window.addEventListener('scroll', position, true);
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(position);

  void nextTick(() => {
    if (!open.value || props.anchor !== trigger || !panel.value) return;
    position();
    if (content.value) observer?.observe(content.value);
    panel.value.focus({ preventScroll: true });
  });

  cleanup(() => {
    document.removeEventListener('click', outside, true);
    document.removeEventListener('keydown', escape, true);
    window.removeEventListener('resize', position);
    window.removeEventListener('scroll', position, true);
    observer?.disconnect();
    if (!open.value && panel.value?.contains(document.activeElement)) {
      void nextTick(() => { if (trigger.isConnected) trigger.focus({ preventScroll: true }); });
    }
  });
});
</script>

<template>
  <div v-if="open && anchor" ref="panel" class="client-popover" role="dialog" :aria-labelledby="titleId" tabindex="-1">
    <div ref="body" class="client-popover-content ui-scrollbar">
      <div ref="content">
        <div class="client-popover-heading">
          <h3 :id="titleId">{{ title }}</h3>
          <slot name="title-actions" />
        </div>
        <slot />
      </div>
    </div>
  </div>
</template>

<style scoped>
.client-popover {
  --popover-surface: #30273b;
  --popover-border: #5e4c70;
  position: fixed; z-index: 120; max-width: calc(100vw - 24px); opacity: 0;
  border-radius: 12px; box-shadow: 0 10px 32px #09070dc0;
}
.client-popover[data-placement] { opacity: 1; }
.client-popover:focus { outline: none; }
.client-popover-content {
  box-sizing: border-box; padding: 12px; overflow: auto; overscroll-behavior: contain;
  border: 1px solid var(--popover-border); border-radius: inherit; background: var(--popover-surface);
}
.client-popover-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 9px; }
.client-popover h3 { margin: 0; font-size: 14px; overflow-wrap: anywhere; }
.client-popover::after {
  content: ''; position: absolute; left: var(--popover-arrow); width: 10px; height: 10px;
  background: var(--popover-surface); pointer-events: none;
}
.client-popover[data-placement='above']::after {
  bottom: 0; transform: translate(-50%, 50%) rotate(45deg);
  border-right: 1px solid var(--popover-border); border-bottom: 1px solid var(--popover-border);
}
.client-popover[data-placement='below']::after {
  top: 0; transform: translate(-50%, -50%) rotate(45deg);
  border-top: 1px solid var(--popover-border); border-left: 1px solid var(--popover-border);
}
</style>
