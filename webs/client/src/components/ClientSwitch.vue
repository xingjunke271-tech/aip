<script setup lang="ts">
import { useId } from 'vue';
const enabled = defineModel<boolean>({ required: true });
defineProps<{ label: string; description?: string; disabled?: boolean }>();
const descriptionId = useId();
</script>

<template>
  <label class="ui-switch" :class="{ disabled }">
    <span><strong>{{ label }}</strong><small v-if="description" :id="descriptionId">{{ description }}</small></span>
    <input v-model="enabled" type="checkbox" role="switch" :disabled="disabled" :aria-label="label" :aria-describedby="description ? descriptionId : undefined" />
    <span class="track" aria-hidden="true"></span>
  </label>
</template>

<style scoped>
.ui-switch { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 44px; cursor: pointer; }
.ui-switch.disabled { opacity: .56; cursor: not-allowed; }
.ui-switch small { display: block; color: var(--muted); }
.ui-switch input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.track { position: relative; flex: 0 0 42px; height: 24px; border-radius: 18px; background: #494253; transition: background-color .2s ease; }
.track::before { content: ''; position: absolute; width: 16px; height: 16px; top: 4px; left: 4px; border-radius: 50%; background: var(--text); transition: transform .2s ease; }
input:checked + .track { background: #7855aa; }
input:checked + .track::before { transform: translateX(18px); }
input:focus + .track { outline: 2px solid var(--purple); outline-offset: 3px; }
input:focus:not(:focus-visible) + .track { outline: none; }
@media (prefers-reduced-motion: reduce) { .track, .track::before { transition: none; } }
</style>

