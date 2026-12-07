<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { discoveryText as t } from '../../locales/discovery';

const props = defineProps<{ query?: string }>();
const keyword = ref('');
const router = useRouter();
watch(() => props.query, value => { keyword.value = value ?? ''; }, { immediate: true });

// 把关键词写入搜索页地址，刷新和历史导航时可恢复。
function submitSearch() {
  const q = keyword.value.trim();
  keyword.value = q;
  void router.push({ name: 'search', query: q ? { q } : {} });
}
</script>

<template>
  <form class="client-input-row character-search-form" role="search" @submit.prevent="submitSearch">
    <input v-model="keyword" type="search" name="q" :aria-label="t('characterName')" maxlength="40" :placeholder="t('searchPlaceholder')" />
    <button type="submit">{{ t('search') }}</button>
  </form>
</template>

<style scoped>
.character-search-form { flex: 0 1 300px; min-width: 0; }
@media (max-width: 700px) {
  .character-search-form { width: 100%; flex-basis: auto; }
}
</style>
