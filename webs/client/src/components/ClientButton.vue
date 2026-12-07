<script setup lang="ts">
import { computed, ref } from 'vue';

const props = withDefaults(defineProps<{
  size?: 'small' | 'medium' | 'large';
  variant?: 'primary' | 'secondary' | 'gold' | 'danger' | 'text';
  type?: 'button' | 'submit' | 'reset';
  disabled?: boolean;
  loading?: boolean;
  block?: boolean;
  action?: (event: MouseEvent) => void | Promise<unknown>;
}>(), { size: 'medium', variant: 'secondary', type: 'button' });
const emit = defineEmits<{ error: [cause: unknown] }>();
const running = ref(false);
const busy = computed(() => props.loading || running.value);

// 等待异步操作结束，期间防止重复点击，并将异常交给调用方。
async function run(event: MouseEvent) {
  if (!props.action) return;
  event.preventDefault();
  if (props.disabled || busy.value) return;
  running.value = true;
  try {
    await props.action(event);
  } catch (error) {
    emit('error', error);
  } finally {
    running.value = false;
  }
}
</script>

<template>
  <button class="ui-button" :class="['ui-button-' + size, 'ui-button-' + variant, { 'ui-button-block': block }]"
    :type="type" :disabled="disabled || busy" :aria-busy="busy || undefined" @click="run">
    <span v-if="busy" class="button-spinner" aria-hidden="true"></span>
    <slot v-if="busy && $slots.loading" name="loading" />
    <slot v-else />
  </button>
</template>

<style scoped>
.button-spinner { width: 1em; height: 1em; flex: none; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: button-spin .7s linear infinite; }
@keyframes button-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .button-spinner { animation: none; } }
</style>
