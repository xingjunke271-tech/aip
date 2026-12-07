<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { clientText as ct } from '../../locales/client';
import { discoveryText as t } from '../../locales/discovery';
import { clientAccount, clientProfilePending } from '../../api/client-api';
import UiIcon from '../../components/UiIcon.vue';
import ClientProfileSetup from '../../components/ClientProfileSetup.vue';
import ClientSegmentedControl from '../../components/ClientSegmentedControl.vue';
import { clientAuthDialog, showClientAuth } from '../../state/client-auth-dialog';
import { accountCheckInToday, accountRealtime, refreshClientOverview } from '../../state/client-account-state';
import CharacterResults from './CharacterResults.vue';
import CharacterSearchForm from './CharacterSearchForm.vue';

const filters = ['recommended', 'men', 'women', 'favorites'] as const;
const filter = ref<(typeof filters)[number]>('recommended');
const filterOptions = computed(() => filters.map(value => ({ value, label: t(value) })));
const banners = [
  { name: '林间', image: '/portraits/lin.png' },
  { name: '江野', image: '/portraits/jiang.png' },
  { name: '苏棠', image: '/portraits/su.png' },
] as const;
const bannerIndex = ref(0);
const banner = ref<HTMLElement>();
const featured = computed(() => banners[bannerIndex.value]!);
const needsCheckIn = computed(() => !!clientAccount.value && accountCheckInToday.value?.claimed === false);
let carouselTimer: number | undefined;

// 切换发现分类，游客打开收藏时先提示登录。
function selectFilter(value: (typeof filters)[number]) {
  filter.value = value;
  if (value === 'favorites' && !clientAccount.value) showClientAuth('login');
}

watch([() => clientAccount.value?.id, () => accountRealtime.value?.localDay], () => {
  if (!accountCheckInToday.value) void refreshClientOverview();
});

onMounted(() => {
  void refreshClientOverview();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const hover = window.matchMedia('(hover: hover)');
  carouselTimer = window.setInterval(() => {
    if (document.hidden || reducedMotion.matches || (hover.matches && banner.value?.matches(':hover'))) return;
    bannerIndex.value = (bannerIndex.value + 1) % banners.length;
  }, 6000);
});
onUnmounted(() => window.clearInterval(carouselTimer));
</script>

<template>
  <section class="client-discovery">
    <header class="page-heading client-discovery-heading">
      <h1>{{ t('headline') }}<span class="purple">.</span></h1>
      <CharacterSearchForm />
    </header>
    <ClientProfileSetup v-if="clientProfilePending && !clientAuthDialog" />
    <section ref="banner" class="discovery-hero client-featured" :aria-label="t('featured')">
      <img class="hero-art" :src="featured.image" alt="" />
      <div class="hero-shade" />
      <div class="hero-copy">
        <span class="hero-label">{{ t('featured') }}</span>
        <h2>{{ featured.name }}</h2>
      </div>
    </section>
    <h2 class="client-section-title"><UiIcon name="spark" /> {{ t('explore') }}</h2>
    <ClientSegmentedControl :model-value="filter" :options="filterOptions" :label="t('filters')"
      variant="plain" size="small" class="client-discovery-tools discovery-filter-control" @update:model-value="selectFilter" />
    <CharacterResults :filter="filter" />
    <section v-if="needsCheckIn" class="ui-panel ui-row discovery-check-in" :aria-label="ct('每日签到')">
      <h2><UiIcon name="gift" :size="20" />{{ ct('每日签到') }}</h2>
      <RouterLink :to="{name:'check-in'}" class="ui-button ui-button-small">{{ ct('签到') }} <UiIcon name="arrow" :size="15" /></RouterLink>
    </section>
  </section>
</template>

<style scoped>
.client-discovery-heading { gap: 18px; }
.client-discovery-heading h1 { font-size: clamp(22px, 3vw, 32px); }
.client-featured { display: flex; align-items: center; margin-bottom: 28px; }
.client-featured .hero-art { inset-block-start: 0; }
.client-featured .hero-copy h2 { margin-bottom: 0; }
.client-section-title { display: flex; align-items: center; gap: 8px; margin: 0 0 14px; font-size: 19px; }
.discovery-check-in { justify-content: space-between; margin-block-start: 20px; }
.discovery-check-in h2 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 16px; }
.discovery-check-in h2 svg { color: var(--purple); }
@media (max-width: 600px) { .discovery-filter-control { width: 100%; } }
</style>

