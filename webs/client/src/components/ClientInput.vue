<script setup lang="ts">
import UiIcon from './UiIcon.vue';

defineOptions({ inheritAttrs: false });
defineProps<{ icon?: string; type?: 'text' | 'search' | 'number' | 'tel' | 'url' }>();
const value = defineModel<string | number>();
</script>

<template>
  <div class="ui-input-frame" :class="{ 'ui-input-with-icon': icon || $slots.prefix }">
    <span v-if="icon || $slots.prefix" class="ui-input-prefix" aria-hidden="true">
      <slot name="prefix"><UiIcon v-if="icon" :name="icon" :size="17" /></slot>
    </span>
    <input v-bind="$attrs" v-model="value" class="ui-input-control" :type="type ?? 'text'" />
  </div>
</template>
