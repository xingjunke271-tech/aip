<script setup lang="ts">
import { authText as t } from '../locales/auth';
import { navigationLabel } from '../locales/client-language';
import UiIcon from './UiIcon.vue';

const emit = defineEmits<{ select: [action: 'language' | 'feedback'] }>();
</script>

<template>
  <div class="sidebar-actions">
    <button type="button" class="ui-button ui-button-text sidebar-action" aria-haspopup="dialog" @click="emit('select', 'language')">
      <UiIcon name="globe" :size="18" /><span>{{ navigationLabel('language') }}</span>
    </button>
    <button type="button" class="ui-button ui-button-text sidebar-action" @click="emit('select', 'feedback')">
      <UiIcon name="chat" :size="18" /><span>{{ t('feedbackLink') }}</span>
    </button>
  </div>
</template>

<style scoped>
.sidebar-actions { display: grid; min-width: 0; }
.ui-button.sidebar-action {
  justify-content: flex-start; padding-inline: 10px; color: var(--muted); font-size: 13px; text-align: start;
}
.sidebar-action svg { flex: none; }
.ui-button.sidebar-action:hover { color: var(--purple); background: var(--ui-control-bg); }
@media (min-width: 701px) and (max-width: 1000px) {
  .ui-button.sidebar-action {
    flex-direction: column; justify-content: center; gap: 2px; padding-inline: 2px;
    font-size: 11px; line-height: 1.25; text-align: center; overflow-wrap: anywhere;
  }
}
</style>
