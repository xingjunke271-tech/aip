<script setup lang="ts">
import { clientText as ct } from '../locales/client';

defineProps<{ max: number; disabled?: boolean }>();
const quantity = defineModel<number>({ required: true });
</script>

<template>
  <div class="quantity-stepper" role="group" :aria-label="ct('数量')">
    <button type="button" :aria-label="ct('减少数量')" :disabled="disabled || quantity <= 1" @click="quantity--">−</button>
    <span aria-live="polite">{{ quantity }}</span>
    <button type="button" :aria-label="ct('增加数量')" :disabled="disabled || quantity >= max" @click="quantity++">+</button>
  </div>
</template>

<style scoped>
.quantity-stepper {
  display: inline-flex;
  align-items: center;
  justify-self: start;
  flex: none;
  border: 1px solid var(--ui-control-border);
  border-radius: 8px;
  background: var(--ui-panel-raised);
  color: var(--text);
}
.quantity-stepper button {
  width: 32px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 16px;
  cursor: pointer;
}
.quantity-stepper button:hover:enabled { background: var(--surface); color: var(--purple); }
.quantity-stepper button:focus-visible { outline: 2px solid var(--purple); outline-offset: -2px; }
.quantity-stepper button:disabled { opacity: .4; cursor: default; }
.quantity-stepper span {
  min-width: 3ch;
  text-align: center;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
</style>
