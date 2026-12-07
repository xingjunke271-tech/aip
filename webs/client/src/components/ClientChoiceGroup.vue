<script setup lang="ts">
import { useId } from 'vue';

const props = defineProps<{
  label: string;
  options: readonly { value: string; label: string; disabled?: boolean }[];
  required?: boolean;
  disabled?: boolean;
  hint?: string;
  error?: string;
}>();
const selected = defineModel<string | string[]>({ required: true });
const id = useId();
</script>

<template>
  <fieldset class="ui-choice-group ui-field" :disabled="props.disabled">
    <legend>{{ props.label }} <span v-if="props.required" class="ui-required" aria-hidden="true">*</span></legend>
    <div class="ui-row ui-choice-options">
      <label v-for="option in props.options" :key="option.value" class="ui-choice" :class="{ 'ui-choice-disabled': option.disabled || props.disabled }">
        <input v-if="Array.isArray(selected)" v-model="selected" type="checkbox" :value="option.value" :disabled="option.disabled"
          :aria-invalid="!!props.error" :aria-describedby="props.error || props.hint ? id : undefined" />
        <input v-else v-model="selected" type="radio" :name="id" :value="option.value" :required="props.required" :disabled="option.disabled"
          :aria-invalid="!!props.error" :aria-describedby="props.error || props.hint ? id : undefined" />
        <span class="ui-choice-mark" aria-hidden="true"></span>
        <span class="ui-choice-label">{{ option.label }}</span>
      </label>
    </div>
    <p v-if="props.error" :id="id" class="ui-field-error" role="alert">{{ props.error }}</p>
    <p v-else-if="props.hint" :id="id" class="ui-field-hint">{{ props.hint }}</p>
  </fieldset>
</template>
