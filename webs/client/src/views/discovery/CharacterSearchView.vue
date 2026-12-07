<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { discoveryText as t } from '../../locales/discovery';
import CharacterResults from './CharacterResults.vue';
import CharacterSearchForm from './CharacterSearchForm.vue';

const route = useRoute();
const keyword = computed(() => typeof route.query.q === 'string' ? route.query.q.trim().slice(0, 40) : '');
</script>

<template>
  <section class="character-search-page">
    <header class="page-heading character-search-heading">
      <h1>{{ t('searchPlaceholder') }}</h1>
      <CharacterSearchForm :query="keyword" />
    </header>
    <CharacterResults v-if="keyword" filter="all" :keyword="keyword" />
  </section>
</template>

<style scoped>
.character-search-heading { gap: 18px; }
.character-search-heading h1 { font-size: clamp(22px, 3vw, 32px); }
</style>
