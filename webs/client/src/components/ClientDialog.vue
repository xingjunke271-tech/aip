<script setup lang="ts">
import { clientText as ct } from '../locales/client';

import { nextTick, onMounted, onUnmounted, ref, useId, watch } from 'vue';
import { supportsNativeDialog } from '../utils/native-dialog';
import { lockPageScroll } from '../utils/page-scroll-lock';
import { registerClientToastLayer } from '../state/client-toast';
import UiIcon from './UiIcon.vue';

const props = defineProps<{ title?: string; closeLabel?: string; hideHeader?: boolean; hideClose?: boolean; drawer?: boolean | 'left'; busy?: boolean; persistent?: boolean }>();
const open = defineModel<boolean>({ required: true });
const emit = defineEmits<{ closed: [] }>();
const native = supportsNativeDialog();
const surface = ref<HTMLElement>();
const rendered = ref(open.value);
const panelVisible = ref(false);
let enterFrame: number | undefined;
const id = useId();
let previousFocus: HTMLElement | undefined;
let restoreScroll: (() => void) | undefined;
let restoreToastLayer: (() => void) | undefined;

// 打开弹窗并锁住页面滚动，旧浏览器使用普通遮罩。
async function syncDialog() {
  cancelEnter();
  if (!open.value) {
    if (panelVisible.value) panelVisible.value = false;
    else if (!surface.value?.querySelector('.ui-dialog-motion-leave-active')) finishClose();
    return;
  }
  if (open.value) {
    const mobile = window.matchMedia('(max-width: 767px), (pointer: coarse)').matches;
    const deferPanel = props.drawer && window.matchMedia('(max-width: 767px)').matches;
    if (!deferPanel) panelVisible.value = true;
    rendered.value = true;
    if (!previousFocus && document.activeElement instanceof HTMLElement) previousFocus = document.activeElement;
    await nextTick();
    if (!open.value || !surface.value?.isConnected) return;
    const node = surface.value;
    const firstOpen = !restoreScroll;
    restoreScroll ??= lockPageScroll();
    if (native) {
      const dialog = node as HTMLDialogElement;
      if (!dialog.open) {
        // 手机把焦点留在弹窗容器，避免原生弹窗聚焦表单控件。
        dialog.toggleAttribute('autofocus', mobile || !!props.drawer);
        dialog.showModal();
      }
    }
    restoreToastLayer ??= registerClientToastLayer(node);

    // 先挂载原生弹窗和遮罩，再让手机抽屉从屏幕外开始动画。
    const reveal = async () => {
      enterFrame = undefined;
      if (!open.value || !surface.value?.isConnected) return;
      panelVisible.value = true;
      if (!native || props.drawer) {
        await nextTick();
        if (open.value) node.querySelector<HTMLElement>('.ui-dialog-panel')?.focus({ preventScroll: true });
      }
    };
    if (firstOpen && deferPanel) {
      enterFrame = requestAnimationFrame(() => {
        enterFrame = requestAnimationFrame(() => { void reveal(); });
      });
    } else {
      void reveal();
    }
  }
}

// 取消还未开始的进场，避免快速关闭后面板再次出现。
function cancelEnter() {
  if (enterFrame !== undefined) cancelAnimationFrame(enterFrame);
  enterFrame = undefined;
}

// 等待退场结束再关闭原生弹窗或移除旧版遮罩。
function finishClose() {
  if (open.value) return;
  const dialog = surface.value as HTMLDialogElement | undefined;
  const wasOpen = !!restoreScroll || !!dialog?.open || rendered.value;
  if (native && dialog?.open) dialog.close();
  rendered.value = false;
  releaseDialog();
  if (wasOpen) emit('closed');
}

// 恢复页面滚动和打开弹窗前的焦点。
function releaseDialog() {
  restoreToastLayer?.();
  restoreToastLayer = undefined;
  restoreScroll?.();
  restoreScroll = undefined;
  if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
  previousFocus = undefined;
}

// 按组件规则关闭弹窗。
function dismiss() { if (!props.busy) open.value = false; }

// 在旧浏览器中补足 Escape 和 Tab 的弹窗行为。
function handleKeys(event: KeyboardEvent) {
  if (native) return;
  if (event.key === 'Escape') { event.preventDefault(); dismiss(); return; }
  if (event.key !== 'Tab') return;
  const elements = [...(surface.value?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]') ?? [])].filter(item => item.getClientRects().length);
  const first = elements[0];
  const last = elements[elements.length - 1];
  if (!first || !last) { event.preventDefault(); return; }
  if (event.shiftKey ? document.activeElement === first || document.activeElement === surface.value?.querySelector('.ui-dialog-panel') : document.activeElement === last) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

onMounted(syncDialog);
watch(open, syncDialog, { flush: 'post' });
onUnmounted(() => { cancelEnter(); releaseDialog(); });
</script>

<template>
  <component :is="native ? 'dialog' : 'div'" v-if="native || rendered" ref="surface"
    class="ui-dialog" :class="{ 'ui-dialog-fallback': !native, 'ui-dialog-drawer': drawer, 'ui-dialog-drawer-left': drawer === 'left', 'ui-dialog-leaving': !open }"
    :role="native ? undefined : 'dialog'" aria-modal="true" :aria-labelledby="!hideHeader && (title || $slots.header) ? id : undefined"
    :aria-label="hideHeader || (!title && !$slots.header) ? title || ct('弹窗') : undefined"
    @cancel.self.prevent="dismiss" @click.self="!persistent && dismiss()" @keydown="handleKeys">
    <Transition name="ui-dialog-motion" appear @after-leave="finishClose">
    <div v-show="panelVisible" class="ui-dialog-panel" :class="{ 'ui-dialog-close-only': !hideClose && (hideHeader || (!title && !$slots.header)) }" tabindex="-1">
      <header v-if="!hideHeader && (title || $slots.header)" class="ui-dialog-header" :class="{ 'ui-dialog-header-with-close': !hideClose }">
        <div :id="id"><slot name="header"><h2>{{ title }}</h2></slot></div>
      </header>
      <button v-if="!hideClose" type="button" class="ui-button ui-button-icon ui-dialog-close" :aria-label="closeLabel ?? ct('关闭')" :disabled="busy" @click="dismiss">
        <UiIcon name="close" :size="20" />
      </button>
      <div class="ui-dialog-content ui-scrollbar"><slot /></div>
      <footer v-if="$slots.footer" class="ui-dialog-footer"><slot name="footer" /></footer>
    </div>
    </Transition>
    <slot name="overlay" />
  </component>
</template>

<style scoped>
.ui-dialog { position: fixed; box-sizing: border-box; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 16px; overflow: hidden; overflow: clip; border: 0; background: transparent; color: var(--text); }
.ui-dialog {
  padding: calc(16px + env(safe-area-inset-top, 0px))
    calc(16px + env(safe-area-inset-right, 0px))
    calc(16px + env(safe-area-inset-bottom, 0px))
    calc(16px + env(safe-area-inset-left, 0px));
}
.ui-dialog[open], .ui-dialog-fallback { display: flex; align-items: center; justify-content: center; }
.ui-dialog::backdrop { background: #0a080dbb; }
.ui-dialog-fallback { z-index: 100; background: #0a080dbb; }
.ui-dialog-panel { position: relative; display: flex; flex-direction: column; width: min(var(--ui-dialog-width, 480px), 100%); max-height: 100%; padding-bottom: 6px; overflow: hidden; border: 0; border-radius: 16px; background: var(--ui-panel-raised); box-shadow: 0 12px 36px rgba(0, 0, 0, .38), 0 2px 8px rgba(0, 0, 0, .18); }
.ui-dialog-header, .ui-dialog-footer { flex: none; display: flex; align-items: center; gap: 10px; padding: 12px 20px; }
.ui-dialog-header { min-height: 69px; }
.ui-dialog-header-with-close { padding-inline-end: 68px; }
.ui-dialog-panel.ui-dialog-close-only { padding-top: 50px; }
.ui-dialog:focus, .ui-dialog-panel:focus { outline: none; }
.ui-dialog-header h2 { margin: 0; font-size: 18px; }
.ui-dialog-content { padding: var(--ui-dialog-content-padding, 10px 20px); min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.ui-dialog-footer { justify-content: flex-end; }
.ui-dialog-drawer[open], .ui-dialog-drawer.ui-dialog-fallback {
  justify-content: flex-end;
  padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px)
    env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
}
.ui-dialog-drawer .ui-dialog-panel { align-self: stretch; width: min(480px, 100%); border-radius: 16px 0 0 16px; }
@media (min-width: 768px) {
  .ui-dialog-drawer .ui-dialog-content { flex: 1 1 auto; }
}
.ui-dialog .ui-button.ui-dialog-close { position: absolute; z-index: 1; inset-block-start: 12px; inset-inline-end: 16px; }
.ui-dialog { --dialog-motion: translateY(8px) scale(.98); }
.ui-dialog-drawer { --dialog-motion: translateX(100%); }
.ui-dialog-motion-enter-active, .ui-dialog-motion-leave-active { transition: transform var(--dialog-duration, .22s) var(--dialog-ease, ease), opacity var(--dialog-duration, .22s) ease; }
.ui-dialog-motion-enter-from, .ui-dialog-motion-leave-to { transform: var(--dialog-motion); opacity: 0; }
.ui-dialog::backdrop, .ui-dialog-fallback { animation: ui-dialog-fade var(--dialog-duration, .22s) var(--dialog-ease, ease); transition: background-color var(--dialog-duration, .22s) var(--dialog-ease, ease); }
.ui-dialog-leaving::backdrop, .ui-dialog-leaving.ui-dialog-fallback { background-color: transparent; }
@keyframes ui-dialog-fade { from { background-color: transparent; } }
@supports ((backdrop-filter: blur(5px)) or (-webkit-backdrop-filter: blur(5px))) {
  .ui-dialog::backdrop, .ui-dialog-fallback {
    background-color: #0a080d85;
    -webkit-backdrop-filter: blur(5px);
    backdrop-filter: blur(5px);
    animation-name: ui-dialog-glass;
    transition-property: background-color, -webkit-backdrop-filter, backdrop-filter;
  }
  .ui-dialog-leaving::backdrop, .ui-dialog-leaving.ui-dialog-fallback {
    background-color: transparent;
    -webkit-backdrop-filter: blur(0);
    backdrop-filter: blur(0);
  }
  @keyframes ui-dialog-glass {
    from { background-color: transparent; -webkit-backdrop-filter: blur(0); backdrop-filter: blur(0); }
  }
}
@media (max-width: 767px) {
  .ui-dialog .ui-dialog-panel { max-height: 90%; padding-bottom: 10px; }
  .ui-dialog-drawer { --dialog-duration: .30s; --dialog-ease: cubic-bezier(.25, .8, .25, 1); }
  /* 同一时长，退场曲线是入场曲线的时间反转。 */
  .ui-dialog-drawer.ui-dialog-leaving { --dialog-ease: cubic-bezier(.75, 0, .75, .2); }
  .ui-dialog-drawer .ui-dialog-motion-enter-from, .ui-dialog-drawer .ui-dialog-motion-leave-to { transform: none; opacity: 1; }
  .ui-dialog-drawer .ui-dialog-motion-enter-active,
  .ui-dialog-drawer .ui-dialog-motion-leave-active {
    will-change: transform;
    transition: none;
    animation: ui-drawer-up .30s cubic-bezier(.25, .8, .25, 1) both;
  }
  .ui-dialog-drawer .ui-dialog-motion-leave-active { animation-direction: reverse; }
  @keyframes ui-drawer-up {
    from { transform: var(--ui-drawer-start, translate3d(0, 100%, 0)); }
    to { transform: translate3d(0, 0, 0); }
  }
  .ui-dialog-drawer[open], .ui-dialog-drawer.ui-dialog-fallback {
    align-items: flex-end;
    padding: calc(12px + env(safe-area-inset-top, 0px)) 0 0;
  }
  .ui-dialog-drawer .ui-dialog-panel {
    width: 100%; align-self: flex-end; border-radius: 18px 18px 0 0;
    padding-right: env(safe-area-inset-right, 0px);
    padding-bottom: calc(10px + env(safe-area-inset-bottom, 0px));
    padding-left: env(safe-area-inset-left, 0px);
  }
  @supports ((backdrop-filter: blur(3px)) or (-webkit-backdrop-filter: blur(3px))) {
    .ui-dialog-drawer::backdrop, .ui-dialog-drawer.ui-dialog-fallback {
      -webkit-backdrop-filter: blur(3px);
      backdrop-filter: blur(3px);
      animation-name: ui-dialog-fade;
      transition-property: background-color;
    }
    .ui-dialog-drawer.ui-dialog-leaving::backdrop, .ui-dialog-drawer.ui-dialog-leaving.ui-dialog-fallback {
      background-color: transparent;
    }
  }
  .ui-dialog-drawer .ui-dialog-close { right: calc(16px + env(safe-area-inset-right, 0px)); }
  .ui-dialog-drawer-left { --ui-drawer-start: translate3d(-100%, 0, 0); }
  .ui-dialog-drawer-left[open], .ui-dialog-drawer-left.ui-dialog-fallback {
    justify-content: flex-start; align-items: stretch; padding: 0;
  }
  .ui-dialog-drawer-left .ui-dialog-panel {
    align-self: stretch; width: min(300px, 85%); max-height: 100%;
    padding: env(safe-area-inset-top, 0px) 0 calc(10px + env(safe-area-inset-bottom, 0px)) env(safe-area-inset-left, 0px);
    border-radius: 0 16px 16px 0;
  }
  .ui-dialog-drawer-left .ui-dialog-content { flex: 1 1 auto; }
  .ui-dialog-drawer-left .ui-dialog-close { top: calc(12px + env(safe-area-inset-top, 0px)); right: 16px; }
}
@media (prefers-reduced-motion: reduce) {
  .ui-dialog-motion-enter-active, .ui-dialog-motion-leave-active, .ui-dialog::backdrop, .ui-dialog-fallback { transition: none !important; animation: none !important; }
}
</style>



