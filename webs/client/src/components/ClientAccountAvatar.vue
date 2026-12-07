<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { clientAccount } from '../api/client-api';
import UiIcon from './UiIcon.vue';

const url = computed(() => clientAccount.value?.avatarUrl);
const initial = computed(() => Array.from(clientAccount.value?.nickname?.trim() || clientAccount.value?.email || '')[0]);
const failed = ref(false);
watch(url, () => { failed.value = false; });
</script>

<template>
  <span class="ui-avatar" aria-hidden="true">
    <img v-if="url && !failed" :src="url" alt="" @error="failed=true" />
    <template v-else-if="initial">{{ initial }}</template>
    <UiIcon v-else name="user" :size="16" />
  </span>
</template>
