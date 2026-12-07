<script setup lang="ts">
import { authText } from '../locales/auth';
import { ref } from 'vue';
import UiIcon from './UiIcon.vue';

defineOptions({ inheritAttrs: false });
defineProps<{ disabled?: boolean; showLabel?: string; hideLabel?: string }>();
const password = defineModel<string>({ required: true });
const visible = ref(false);
</script>

<template>
  <div class="password-input">
    <input
      v-bind="$attrs"
      v-model="password"
      class="password-field"
      :type="visible ? 'text' : 'password'"
      :disabled="disabled"
    />
    <button
      type="button"
      class="password-toggle"
      :disabled="disabled"
      :aria-label="visible ? hideLabel ?? authText('hidePassword') : showLabel ?? authText('showPassword')"
      :title="visible ? hideLabel ?? authText('hidePassword') : showLabel ?? authText('showPassword')"
      @click="visible = !visible"
    >
      <UiIcon :name="visible ? 'eye-off' : 'eye'" :size="18" />
    </button>
  </div>
</template>

<style scoped>
.password-input { position: relative; }
.password-input .password-field { padding-inline-end: 48px; }
.password-field::-ms-reveal { display: none; }
.password-input .password-toggle {
  position: absolute;
  inset-block: 0;
  inset-inline-end: 2px;
  display: grid;
  place-items: center;
  width: 44px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--muted);
}
.password-toggle:hover, .password-toggle:focus-visible { color: var(--text); }
</style>
