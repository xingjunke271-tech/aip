<script setup lang="ts">
import UiIcon from '../../components/UiIcon.vue';

defineProps<{ icon: string; title: string; description?: string }>();
</script>

<template>
  <div class="ui-panel ui-empty account-empty">
    <span class="account-empty-icon"><UiIcon :name="icon" :size="24" /></span>
    <strong>{{ title }}</strong>
    <p v-if="description">{{ description }}</p>
    <div v-if="$slots.default" class="account-empty-action"><slot /></div>
  </div>
</template>

<style scoped>
.account-empty {
  min-height: 240px;
  gap: 6px;
  padding: 24px 16px;
}
.account-empty-icon {
  display: grid;
  place-items: center;
  width: 48px;
  height: 48px;
  margin-bottom: 4px;
  border-radius: var(--ui-radius);
  background: var(--ui-panel-raised);
  color: var(--purple);
}
.account-empty p {
  max-width: 42ch;
  font-size: 13px;
}
.account-empty-action {
  margin-top: 6px;
}
</style>
