<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue';
import { clientToastLayer, clientToastNotice, type ClientToastTone } from '../state/client-toast';
const props = defineProps<{ shared?: boolean; preview?: { text: string; tone: ClientToastTone } }>();
const text = ref('');
const tone = ref<ClientToastTone>('info');
let timer: ReturnType<typeof setTimeout> | undefined;

// 显示一条提示，重复调用时替换旧提示并重新计时。
function show(message: string, kind: ClientToastTone = 'info') {
  clearTimeout(timer);
  text.value = message;
  tone.value = kind;
  timer = setTimeout(() => { text.value = ''; }, 3000);
}

if (props.shared) watch(clientToastNotice, notice => { if (notice) show(notice.text, notice.tone); });
onUnmounted(() => clearTimeout(timer));
defineExpose({ show });
</script>

<template>
  <div v-if="preview" class="toast-content" :class="preview.tone">{{ preview.text }}</div>
  <Teleport v-else :to="(shared && clientToastLayer) || 'body'">
    <div class="toast-region" role="status" aria-live="polite" aria-atomic="true">
      <Transition name="toast">
        <div v-if="text" class="toast-content" :class="tone">{{ text }}</div>
      </Transition>
    </div>
  </Teleport>
</template>

<style scoped>
.toast-region { position: fixed; inset: 10% 0 auto; top: max(10%, env(safe-area-inset-top, 0px)); z-index: 120; display: flex; justify-content: center; padding-inline: 16px; pointer-events: none; }
.toast-content { max-width: 420px; padding: 10px 16px; border-radius: 10px; background: color-mix(in srgb, var(--ui-panel-raised) 80%, transparent); -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px); color: var(--text); box-shadow: 0 6px 24px #08060a70; overflow-wrap: anywhere; }
.toast-content.success { color: var(--ui-success); }
.toast-content.error { color: var(--ui-danger); }
.toast-enter-active, .toast-leave-active { transition: opacity .18s, transform .18s; }
.toast-enter-from, .toast-leave-to { opacity: 0; transform: translateY(8px); }
@media (prefers-reduced-motion: reduce) { .toast-enter-active, .toast-leave-active { transition: none; } }
</style>

