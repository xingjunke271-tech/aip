<script setup lang="ts">
import { computed, ref } from "vue";
import characterOptions from "@aip/contracts/character-options.json";
import {
  account,
  characters,
  portrait,
  signedToday,
  openDialog,
} from "../../prototype/state";
import UiIcon from "@client/components/UiIcon.vue";
import CharacterCard from "../../components/CharacterCard.vue";
import ClientSegmentedControl from "@client/components/ClientSegmentedControl.vue";
const filter = ref("为你推荐");
const filterOptions = ["为你推荐", "女生", "男生", "心动收藏"].map(value => ({ value, label: value }));
const search = ref("");
const countryRegion = ref("");
const publicCharacters = computed(() =>
  characters.filter((c) => c.access === "public"),
);
const recommended = computed(() => {
  if (!account.gender) return publicCharacters.value;
  const opposite = account.gender === "男" ? "女" : "男";
  return [...publicCharacters.value].sort((a, b) =>
    Number(b.gender === opposite) - Number(a.gender === opposite),
  );
});
const featured = computed(() => recommended.value[0]);
const filtered = computed(() =>
  (filter.value === "心动收藏"
    ? characters.filter((c) => c.favorite)
    : filter.value === "为你推荐" ? recommended.value : publicCharacters.value
  ).filter(
    (c) =>
      (!countryRegion.value || c.countryRegion === countryRegion.value) &&
      (filter.value !== "女生" || c.gender === "女") &&
      (filter.value !== "男生" || c.gender === "男") &&
      (filter.value !== "心动收藏" || c.favorite) &&
      `${c.name}${c.occupation}`.includes(
        search.value.trim(),
      ),
  ),
);
</script>
<template>
  <div class="page discover-page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">A LITTLE CLOSER, EVERY DAY</p>
        <h1>让每一次相遇，都有回响<span class="purple">.</span></h1>
      </div>
      <label class="search-field"
        ><UiIcon name="search" :size="18" /><input
          v-model="search"
          aria-label="搜索角色"
          placeholder="寻找你的心动角色"
      /></label>
    </div>
    <section v-if="featured" class="discovery-hero">
      <img
        class="hero-art"
        :src="portrait(featured.id)"
        :alt="`${featured.name}的心动推荐`"
      />
      <div class="hero-shade" />
      <div class="hero-copy">
        <span class="hero-label"><span class="tiny-dot" /> 今日心动推荐</span>
        <h2>世界很大，<br />总有人<span>懂你的微小日常。</span></h2>
        <p>从一句「你好」开始，慢慢成为彼此的特别。</p>
        <button
          class="button primary"
          @click="openDialog('detail', featured.id)"
        >
          遇见{{ featured.name }} <UiIcon name="arrow" :size="17" />
        </button>
        <div class="hero-pagination">
          <i class="active" /><span>A MOMENT, JUST FOR YOU</span>
        </div>
      </div>
      <div class="hero-note">
        <UiIcon name="book" :size="18" />
        <div>
          {{ featured.name }} <span>{{ featured.occupation }}</span>
        </div>
      </div>
    </section>
    <section class="discovery-section">
      <div class="section-title">
        <h2><UiIcon name="spark" /> 发现心动</h2>
        <span class="muted">每一种性格，都值得被认真了解</span>
      </div>
      <div class="character-background-filters"><label>国家／地区<select v-model="countryRegion"><option value="">全部</option><option v-for="item in characterOptions.countryRegions" :key="item.value" :value="item.value">{{item.label}}</option></select></label></div>
      <div class="filter-line">
        <ClientSegmentedControl v-model="filter" :options="filterOptions" label="筛选角色"
          variant="plain" size="small" class="discovery-filter-control" />
        <span class="filter-count">{{ filtered.length }} 位角色</span>
      </div>
      <div v-if="filtered.length" class="character-grid">
        <CharacterCard
          v-for="character in filtered"
          :key="character.id"
          :character="character"
        />
      </div>
      <div v-else class="empty-state">
        <UiIcon name="search" :size="32" />
        <h3>
          {{
            publicCharacters.length
              ? "暂时没有遇见合适的角色"
              : "暂时没有可攻略的公开角色"
          }}
        </h3>
        <p>
          {{
            publicCharacters.length
              ? "试试其他关键词，或换一个筛选条件。"
              : "私人角色已收进「我的角色」，可以在那里继续陪伴。"
          }}
        </p>
        <button
          v-if="publicCharacters.length"
          class="button secondary"
          @click="
            search = '';
            filter = '为你推荐';
          "
        >
          查看公开角色
        </button>
        <RouterLink v-else to="/collection" class="button secondary"
          >查看我的角色</RouterLink
        >
      </div>
    </section>
    <section class="discovery-extras">
      <div class="soft-banner">
        <span class="banner-icon"><UiIcon name="gift" :size="26" /></span>
        <div>
          <h3>把今天的小幸运，也带给 TA</h3>
          <p>每天来见一面，连续签到第 3、7 天还有额外奖励。</p>
        </div>
        <RouterLink to="/check-in" class="button secondary small">
          {{ signedToday ? "查看签到记录" : "去签到" }}
          <UiIcon name="arrow" :size="16" />
        </RouterLink>
      </div>
      <div class="quiet-note">
        <UiIcon name="shield" :size="21" />
        <p>自在表达，安心相处<span>你的聊天与记忆，仅属于你自己。</span></p>
      </div>
    </section>
    <p class="page-footnote">
      每个角色都是 AI 虚拟伙伴 · 仅面向成年人 · 温和恋爱与日常陪伴
    </p>
  </div>
</template>

<style scoped>
@media (max-width: 600px) { .discovery-filter-control { width: 100%; } }
</style>
