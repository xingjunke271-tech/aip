<script setup lang="ts">
import { clientText as ct } from '../locales/client';

import { computed, ref, useId } from 'vue';

defineOptions({ inheritAttrs: false });
defineProps<{ suggestionsLabel?: string }>();
const email = defineModel<string>({ required: true });
const domains = ['qq.com', '163.com', '126.com', 'gmail.com', 'outlook.com', 'icloud.com'];
const listId = useId() + '-email-domains';
const focused = ref(false);
const dismissed = ref(false);
const activeIndex = ref(-1);

const suggestions = computed(() => {
  const [name, domain = '', extra] = email.value.trim().split('@');
  if (!name || /\s/.test(name) || extra !== undefined) return [];
  const prefix = domain.toLowerCase();
  if (domains.includes(prefix)) return [];
  return domains
    .filter(suffix => suffix.startsWith(prefix))
    .map(suffix => name + '@' + suffix)
    .filter(address => address.length <= 254);
});
const expanded = computed(() => focused.value && !dismissed.value && suggestions.value.length > 0);

// 输入或重新聚焦时恢复建议，并清除之前的选中项。
function resetSuggestions() {
  dismissed.value = false;
  activeIndex.value = -1;
}

// 应用选中的邮箱地址并收起建议。
function selectAddress(address: string) {
  email.value = address;
  dismissed.value = true;
  activeIndex.value = -1;
}

// 用方向键浏览建议，回车应用，Escape 收起。
function handleKeydown(event: KeyboardEvent) {
  if (event.isComposing || !expanded.value) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    dismissed.value = true;
    return;
  }
  const count = suggestions.value.length;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const current = activeIndex.value < 0 && step < 0 ? 0 : activeIndex.value;
    activeIndex.value = (current + step + count) % count;
    return;
  }
  const address = suggestions.value[activeIndex.value];
  if (event.key === 'Enter' && address) {
    event.preventDefault();
    selectAddress(address);
  }
}
</script>

<template>
  <div class="email-input">
    <input
      v-bind="$attrs"
      v-model="email"
      type="email"
      role="combobox"
      autocapitalize="none"
      :spellcheck="false"
      aria-autocomplete="list"
      :aria-expanded="expanded"
      :aria-controls="expanded ? listId : undefined"
      :aria-activedescendant="expanded && activeIndex >= 0 ? listId + '-' + activeIndex : undefined"
      @focus="focused = true; resetSuggestions()"
      @blur="focused = false"
      @input="resetSuggestions"
      @keydown="handleKeydown"
    />
    <ul v-if="expanded" :id="listId" class="email-suggestions" role="listbox" :aria-label="suggestionsLabel ?? ct('邮箱地址建议')">
      <li
        v-for="(address, index) in suggestions"
        :id="listId + '-' + index"
        :key="address"
        role="option"
        :aria-selected="index === activeIndex"
        @pointerdown.prevent
        @click="selectAddress(address)"
      >
        {{ address }}
      </li>
    </ul>
  </div>
</template>

<style scoped>
.email-input { position: relative; min-width: 0; }
.email-suggestions {
  position: absolute;
  z-index: 2;
  inset-inline: 0;
  top: calc(100% + 4px);
  margin: 0;
  padding: 4px;
  list-style: none;
  color: var(--text);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 9px;
  box-shadow: 0 8px 20px rgb(0 0 0 / 30%);
}
.email-suggestions li {
  padding: 8px 10px;
  border-radius: 5px;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.email-suggestions li:hover, .email-suggestions li[aria-selected="true"] {
  background: #392b4c;
  color: var(--text);
}
</style>
