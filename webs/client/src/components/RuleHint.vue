<script setup lang="ts">
import { clientText as ct } from '../locales/client';

import { ref, useId, onMounted, onBeforeUnmount } from "vue";
defineProps<{ label: string }>();
const id = useId();
const root = ref<HTMLElement>();
const visible = ref(false);
const position = ref({ left: "0px", top: "0px" });
// 将规则浮层限制在当前视口内，避免手机窄屏溢出。
function show() {
  const rect = root.value?.getBoundingClientRect();
  if (!rect) return;
  const width = Math.min(300, window.innerWidth - 32);
  position.value = {
    left: `${Math.max(16, Math.min(rect.left, window.innerWidth - width - 16))}px`,
    top: `${Math.min(rect.bottom + 8, Math.max(16, window.innerHeight - 270))}px`,
  };
  visible.value = true;
}
// 点击问号切换说明，触屏无需依赖悬停。
function toggle() {
  if (visible.value) visible.value = false;
  else show();
}
// 点击组件外部关闭规则说明。
function outside(event: PointerEvent) {
  if (!root.value?.contains(event.target as Node)) visible.value = false;
}
// 页面滚动、缩放或键盘关闭时收起浮层。
function close() {
  visible.value = false;
}
onMounted(() => {
  document.addEventListener("pointerdown", outside);
  window.addEventListener("resize", close);
  window.addEventListener("scroll", close, true);
});
onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", outside);
  window.removeEventListener("resize", close);
  window.removeEventListener("scroll", close, true);
});
</script>
<template>
  <span
    ref="root"
    class="rule-hint"
    @pointerenter="
      (event) => {
        if (event.pointerType === 'mouse') show();
      }
    "
    @pointerleave="
      (event) => {
        if (event.pointerType === 'mouse') close();
      }
    "
    @keydown.esc.stop="close"
    @focusout="close"
  >
    <button
      type="button"
      class="rule-trigger"
      :aria-label="ct('{0}规则',label)"
      :aria-expanded="visible"
      :aria-describedby="visible ? id : undefined"
      @click="toggle"
      @keydown.enter.prevent="show"
      @keydown.space.prevent="show"
    >
      <span aria-hidden="true">?</span>
    </button>
    <span
      v-if="visible"
      :id="id"
      role="tooltip"
      class="rule-popover"
      :style="position"
      ><strong>{{ ct('{0}规则',label) }}</strong><span class="rule-body"><slot /></span
    ></span>
  </span>
</template>
<style scoped>
.rule-hint {
  display: inline-flex;
  margin-left: 2px;
}
.rule-trigger {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  padding: 4px;
  color: #ad9bbb;
  background: none;
  border: 0;
  cursor: help;
}
.rule-trigger > span {
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border: 1px solid currentColor;
  border-radius: 50%;
  font-size: 11px;
  line-height: 1;
}
.rule-trigger:focus-visible {
  outline: 2px solid #cba4ec;
  border-radius: 6px;
}
.rule-popover {
  position: fixed;
  z-index: 120;
  width: min(300px, calc(100vw - 32px));
  max-height: min(250px, calc(100dvh - 32px));
  overflow-y: auto;
  padding: 16px;
  border: 1px solid #665172;
  border-radius: 12px;
  background: #2c2235;
  box-shadow: 0 12px 36px #0008;
  color: #e7deec;
  text-align: left;
  font-size: 12px;
  line-height: 1.8;
  font-weight: 400;
}
.rule-popover > strong {
  display: block;
  font-size: 14px;
  margin-bottom: 7px;
}
.rule-body {
  display: block;
  white-space: normal;
}
.rule-body :deep(p) {
  margin: 5px 0;
}
.rule-hint::after {
  content: "";
  position: absolute;
  height: 10px;
  width: 30px;
  margin-top: 24px;
}
</style>
