<script setup lang="ts">
import { clientText as ct } from '../locales/client';

import { computed, onMounted, onUnmounted, ref, useId } from 'vue';
import UiIcon from './UiIcon.vue';
import { supportsNativeDialog } from '../utils/native-dialog';
import { lockPageScroll } from '../utils/page-scroll-lock';

defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<{
  options: readonly { value: string; label: string; disabled?: boolean }[];
  label?: string;
  disabled?: boolean;
  icon?: string;
}>(), { label: '请选择' });
const selected = defineModel<string>({ required: true });
const mobile = ref(false);
const picker = ref<HTMLDialogElement>();
const draft = ref('');
const headingId = useId();
const selectedLabel = computed(() => props.options.find(option => option.value === selected.value)?.label ?? ct('请选择'));
const canConfirm = computed(() => !props.disabled && props.options.some(option => option.value === draft.value && !option.disabled));
let breakpoint: MediaQueryList | undefined;
let releaseScroll: (() => void) | undefined;

// 在切换到桌面布局时关闭移动选择弹窗。
function updateMode() {
  mobile.value = supportsNativeDialog() && (breakpoint?.matches ?? false);
  if (!mobile.value) {
    picker.value?.close();
    unlockPickerScroll();
  }
}

// 打开选择弹窗，暂存当前值以便取消。
function openPicker() {
  const dialog = picker.value;
  if (!dialog || dialog.open || props.disabled) return;
  draft.value = selected.value;
  dialog.showModal();
  releaseScroll ??= lockPageScroll();
}

// 关闭选择器时仅释放它持有的页面滚动锁。
function unlockPickerScroll() {
  if (picker.value?.open) return;
  releaseScroll?.();
  releaseScroll = undefined;
}

// 确认本次选择并更新表单。
function confirmChoice() {
  if (!canConfirm.value) return;
  selected.value = draft.value;
  picker.value?.close();
}

// 点击面板外部时直接取消选择。
function dismissBackdrop(event: MouseEvent) {
  if (event.target === picker.value) picker.value?.close();
}

onMounted(() => {
  breakpoint = window.matchMedia('(max-width: 767px), (pointer: coarse)');
  updateMode();
  breakpoint.addEventListener('change', updateMode);
});
onUnmounted(() => {
  breakpoint?.removeEventListener('change', updateMode);
  releaseScroll?.();
});
</script>

<template>
  <div class="client-select ui-input-frame" :class="{ 'ui-input-with-icon': icon || $slots.prefix }">
    <span v-if="icon || $slots.prefix" class="ui-input-prefix" aria-hidden="true">
      <slot name="prefix"><UiIcon v-if="icon" :name="icon" :size="17" /></slot>
    </span>
    <select v-if="!mobile" v-bind="$attrs" v-model="selected" class="select-control" :disabled="disabled">
      <option v-for="option in options" :key="option.value" :value="option.value" :disabled="option.disabled">
        {{ option.label }}
      </option>
    </select>
    <button v-else v-bind="$attrs" type="button" class="select-control" aria-haspopup="dialog" :disabled="disabled" @click="openPicker">
      {{ selectedLabel }}
    </button>
  </div>

  <dialog v-if="mobile" ref="picker" class="select-picker" autofocus :aria-labelledby="headingId" @click="dismissBackdrop" @close="unlockPickerScroll">
    <div class="picker-panel">
      <header class="picker-header">
        <h2 :id="headingId">{{ label==='请选择'?ct('请选择'):label }}</h2>
        <button type="button" class="picker-close" :aria-label="ct('取消')" @click="picker?.close()">
          <UiIcon name="close" :size="20" />
        </button>
      </header>
      <div class="picker-options ui-scrollbar" role="radiogroup" :aria-labelledby="headingId">
        <label v-for="option in options" :key="option.value" class="picker-option" :class="{ selected: draft === option.value, disabled: disabled || option.disabled }">
          <input v-model="draft" type="radio" :name="headingId" :value="option.value" :disabled="disabled || option.disabled">
          <span>{{ ct(option.label) }}</span>
          <UiIcon v-if="draft === option.value" name="check" :size="20" />
        </label>
      </div>
      <footer class="picker-footer">
        <button type="button" class="picker-confirm" :disabled="!canConfirm" @click="confirmChoice">{{ ct('确定') }}</button>
      </footer>
    </div>
  </dialog>
</template>

<style scoped>
.client-select { position: relative; min-width: 0; }
.client-select .select-control {
  display: block;
  appearance: none;
  width: 100%;
  min-height: 44px;
  padding: 10px 12px;
  padding-inline-start: var(--ui-input-start, 12px);
  padding-inline-end: 36px;
  border: 1px solid var(--ui-control-border);
  border-radius: 9px;
  background: var(--ui-control-bg);
  color: inherit;
  color-scheme: dark;
  font: inherit;
  text-align: start;
}
.client-select .select-control:focus-visible { outline: 1px solid var(--ui-input-focus); outline-offset: 0; }
.select-control:disabled { opacity: .65; }
.client-select::after {
  position: absolute;
  inset-block-start: 50%;
  inset-inline-end: 16px;
  width: 7px;
  height: 7px;
  border: solid var(--muted);
  border-width: 0 1.5px 1.5px 0;
  content: '';
  pointer-events: none;
  transform: translateY(-70%) rotate(45deg);
}
.select-picker {
  position: fixed;
  inset: auto 0 0;
  width: min(100%, 540px);
  max-width: none;
  max-height: 90vh;
  max-height: 90dvh;
  margin: 0 auto;
  padding: 0;
  overflow: hidden;
  border: 1px solid #564560;
  border-bottom: 0;
  border-radius: 18px 18px 0 0;
  background: #201927;
  color: var(--text);
}
.select-picker:focus { outline: none; }
.select-picker::backdrop { background: rgb(10 8 13 / 70%); }
.picker-panel {
  display: flex; flex-direction: column; max-height: inherit;
  padding-left: env(safe-area-inset-left, 0px);
  padding-right: env(safe-area-inset-right, 0px);
}
.picker-header, .picker-footer { flex: none; padding: 12px 16px; }
.picker-header { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.picker-header h2 { margin: 0; font-size: 17px; }
.picker-header .picker-close { display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; background: transparent; color: var(--muted); }
.picker-options { min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 0 16px; }
.picker-option { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 48px; padding: 8px 12px; border-radius: 8px; cursor: pointer; }
.picker-option + .picker-option { margin-top: 4px; }
.picker-option input[type=radio] { position: absolute; width: 1px; height: 1px; opacity: 0; }
.picker-option.selected { background: #3a294a; color: #dfc6ef; }
.picker-option:focus-within { outline: 1px solid var(--ui-input-focus); outline-offset: -1px; }
.picker-option.disabled { opacity: .55; cursor: default; }
.picker-footer { padding-bottom: calc(20px + env(safe-area-inset-bottom, 0px)); }
.picker-footer .picker-confirm { width: 100%; min-height: 44px; border: 0; border-radius: 9px; background: #c8abe5; color: #21192a; font: inherit; }
.picker-confirm:disabled { opacity: .55; }
</style>



