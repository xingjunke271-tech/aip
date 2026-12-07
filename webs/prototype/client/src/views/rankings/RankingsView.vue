<script setup lang="ts">
import { computed, ref } from "vue";
import {
  account,
  characters,
  openDialog,
  portrait,
} from "../../prototype/state";
import {
  rankEntries,
  rankingPeriods,
  rankingPeriodStart,
  type RankingPeriod,
} from "../../prototype/rankings";
import UiIcon from "@client/components/UiIcon.vue";
import ClientSegmentedControl from "@client/components/ClientSegmentedControl.vue";
import RankingRulesDialog from "@client/components/RankingRulesDialog.vue";

const tab = ref<"characters" | "users">("characters");
const boardOptions = [
  { value: "characters", label: "角色人气榜", icon: "heart" },
  { value: "users", label: "用户攻略榜", icon: "trophy" },
] as const;
const periodOptions = rankingPeriods.map(({ id, label }) => ({ value: id, label }));
const showRules = ref(false);
const period = ref<RankingPeriod>("all");
const selectedPeriod = computed(
  () => rankingPeriods.find((item) => item.id === period.value)!,
);
const startDate = computed(() =>
  rankingPeriodStart(account.quotaDate, period.value),
);
const myScore = computed(
  () =>
    account.completedCharacterIds.filter((id) => {
      const date = account.completedCharacterDates[id];
      return date && date >= startDate.value && date <= account.quotaDate;
    }).length,
);
// 原型各周期独立去重互动人数，不读取或展示其他用户的聊天内容。
const demoPopularity: Record<string, Record<RankingPeriod, number>> = {
  lin: { day: 46, week: 238, month: 716, all: 1286 },
  shen: { day: 32, week: 195, month: 580, all: 963 },
  yue: { day: 21, week: 142, month: 463, all: 842 },
  lu: { day: 18, week: 121, month: 392, all: 726 },
};
const userScores: Record<string, Record<RankingPeriod, number>> = {
  "demo-01": { day: 1, week: 3, month: 6, all: 12 },
  "demo-02": { day: 2, week: 4, month: 7, all: 9 },
  "demo-03": { day: 0, week: 2, month: 4, all: 7 },
  "demo-04": { day: 1, week: 3, month: 5, all: 7 },
  "demo-05": { day: 0, week: 1, month: 2, all: 3 },
};
const popularity = computed(() =>
  rankEntries(
    characters
      .filter((character) => character.access === "public")
      .map((character) => ({
        ...character,
        score: demoPopularity[character.id]?.[period.value] ?? 0,
      })),
  ),
);
const userRanking = computed(() =>
  rankEntries(
    [
      {
        id: "demo-01",
        name: "晚风来信",
        score: userScores["demo-01"]![period.value],
        color: "#80556b",
      },
      {
        id: "demo-02",
        name: "月亮邮差",
        score: userScores["demo-02"]![period.value],
        color: "#655d91",
      },
      {
        id: "demo-03",
        name: "橘子汽水",
        score: userScores["demo-03"]![period.value],
        color: "#99704e",
      },
      {
        id: "demo-04",
        name: "星野漫游",
        score: userScores["demo-04"]![period.value],
        color: "#4f797a",
      },
      {
        id: "demo-05",
        name: "听雨",
        score: userScores["demo-05"]![period.value],
        color: "#697b94",
      },
      {
        id: "me",
        name: account.nickname,
        score: myScore.value,
        color: "#85679e",
      },
    ].filter((user) => user.score > 0),
  ),
);
const mine = computed(() => userRanking.value.find((user) => user.id === "me"));
</script>

<template>
  <div class="page rankings-page">
    <header class="page-heading">
      <div>
        <p class="eyebrow">THE HEART CHARTS</p>
        <h1>心动排行榜<span class="purple">.</span></h1>
        <p class="muted">遇见大家喜欢的角色，也记录每一次认真靠近。</p>
      </div>
      <button
        class="button secondary"
        aria-haspopup="dialog"
        @click="showRules = true"
      >
        <UiIcon name="book" :size="17" />榜单规则
      </button>
    </header>
    <RankingRulesDialog v-model="showRules" class="prototype-ranking-rules" />
    <ClientSegmentedControl v-model="tab" :options="boardOptions" label="选择榜单" class="ranking-tabs" />
    <ClientSegmentedControl v-model="period" :options="periodOptions" label="选择榜单周期"
      variant="plain" size="small" class="period-filter" />
    <section class="ranking-board">
      <div class="ranking-board-heading">
        <div>
          <p class="eyebrow">
            {{
              tab === "characters"
                ? "POPULAR CHARACTERS"
                : "MOMENTS TO REMEMBER"
            }}
          </p>
          <h2>{{ tab === "characters" ? "人气相遇" : "攻略成就" }}</h2>
        </div>
        <span class="ranking-period"
          >{{ selectedPeriod.label }}</span
        >
      </div>
      <template v-if="tab === 'characters'">
        <div v-if="!popularity.length" class="empty-state">
          <UiIcon name="heart" :size="36" />
          <h3>新的心动，正在路上</h3>
          <p>当前没有公开角色，私人伴侣不会出现在人气榜中。</p>
          <RouterLink to="/collection" class="button secondary"
            >查看我的角色</RouterLink
          >
        </div>
        <ol v-else class="ranking-list">
          <li
            v-for="character in popularity"
            :key="character.id"
            class="ranking-row character-rank"
          >
            <span
              class="rank-number"
              :class="{ podium: character.rank <= 3 }"
              >{{ String(character.rank).padStart(2, "0") }}</span
            >
            <img
              class="rank-portrait"
              :src="portrait(character.id)"
              :alt="character.name"
            />
            <div class="rank-profile">
              <h3>{{ character.name }}</h3>
              <p>{{ character.occupation }}</p>
              <span class="rank-quote">{{ character.quote }}</span>
            </div>
            <div class="rank-score">
              <strong>{{ character.score.toLocaleString() }}</strong
              ><span>人互动</span>
            </div>
            <button
              class="button secondary small rank-action"
              @click="openDialog('detail', character.id)"
            >
              认识 TA<UiIcon name="arrow" :size="15" />
            </button>
          </li>
        </ol>
      </template>
      <template v-else>
        <div class="my-ranking">
          <span class="my-ranking-icon"
            ><UiIcon name="trophy" :size="25"
          /></span>
          <div>
            <strong>我的攻略成绩</strong>
            <p>每一次完成，都值得记录。</p>
          </div>
          <div class="my-ranking-result">
            <strong>{{ mine ? `第 ${mine.rank} 名` : "暂未上榜" }}</strong
            ><span>{{ myScore }} 位完全攻略</span>
          </div>
        </div>
        <ol class="ranking-list">
          <li
            v-for="user in userRanking"
            :key="user.id"
            class="ranking-row"
            :class="{ 'is-me': user.id === 'me' }"
          >
            <span class="rank-number" :class="{ podium: user.rank <= 3 }">{{
              String(user.rank).padStart(2, "0")
            }}</span>
            <span class="rank-user-avatar" :style="{ background: user.color }"
              ><img
                v-if="user.id === 'me' && account.avatar"
                :src="account.avatar"
                alt="我的头像"
              /><template v-else>{{ Array.from(user.name)[0] }}</template></span
            >
            <div class="rank-profile">
              <h3>
                {{ user.name
                }}<span v-if="user.id === 'me'" class="me-label">我</span>
              </h3>
              <p>{{ user.id === "me" ? "继续记录你的心动" : "记录每一次心动" }}</p>
            </div>
            <div class="rank-score">
              <strong>{{ user.score }}</strong
              ><span>位完全攻略</span>
            </div>
          </li>
        </ol>
      </template>
    </section>
    <p class="ranking-footnote">
      <UiIcon
        name="shield"
        :size="15"
      />榜单只展示统计，不展示任何人的私密聊天与记忆。
    </p>
  </div>
</template>

<style scoped>
.rank-user-avatar {
  overflow: hidden;
}
.rank-user-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.rank-profile h3 {
  overflow-wrap: anywhere;
}
.period-filter {
  margin: 0 0 10px;
}
.rankings-page {
  max-width: 1200px;
}
.page-heading .muted {
  margin-top: 12px;
}
.ranking-tabs {
  margin: 28px 0 22px;
}
.ranking-board {
  overflow: hidden;
  background: #1d1723;
  border: 1px solid #483450;
  border-radius: 20px;
}
.ranking-board-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 30px;
  background:
    radial-gradient(ellipse at top right, #76515144, transparent 75%), #251c2f;
  border-bottom: 1px solid var(--border);
}
.ranking-board-heading h2 {
  margin-top: 8px;
  font-size: 23px;
}
.ranking-period {
  font-size: 11px;
  color: #cab2ce;
  white-space: nowrap;
}
.ranking-list {
  padding: 0 26px;
  list-style: none;
}
.ranking-row {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 24px 0;
  border-bottom: 1px solid #372a40;
}
.ranking-row:last-child {
  border-bottom: 0;
}
.rank-number {
  width: 28px;
  flex-shrink: 0;
  font-size: 21px;
  font-style: italic;
  color: #8d7b99;
  font-variant-numeric: tabular-nums;
}
.rank-number.podium {
  color: #e4be85;
}
.rank-portrait {
  width: 68px;
  height: 84px;
  border-radius: 12px;
  object-fit: cover;
  object-position: top;
}
.rank-profile {
  flex: 1;
  min-width: 0;
}
.rank-profile h3 {
  font-size: 16px;
}
.rank-profile p {
  color: var(--muted);
  font-size: 12px;
  margin-top: 7px;
}
.rank-quote {
  display: block;
  margin-top: 12px;
  color: #bba9c5;
  font-size: 12px;
}
.rank-score {
  display: grid;
  gap: 6px;
  text-align: right;
  flex-shrink: 0;
}
.rank-score strong {
  font-size: 23px;
  color: #dcb9ec;
  font-variant-numeric: tabular-nums;
}
.rank-score span {
  font-size: 11px;
  color: var(--muted);
}
.rank-user-avatar {
  width: 43px;
  height: 43px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: #fff;
  flex-shrink: 0;
}
.my-ranking {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 22px 28px;
  background: #33243d;
  border-bottom: 1px solid #584365;
}
.my-ranking-icon {
  color: #dfb77f;
}
.my-ranking p {
  font-size: 11px;
  color: var(--muted);
  margin-top: 7px;
}
.my-ranking-result {
  margin-left: auto;
  display: grid;
  gap: 7px;
  text-align: right;
}
.my-ranking-result span {
  font-size: 11px;
  color: #ceb2e1;
}
.is-me h3 {
  color: #dcb9ec;
}
.me-label {
  font-size: 10px;
  background: #503562;
  border-radius: 4px;
  margin-left: 8px;
  padding: 2px 5px;
}
.ranking-footnote {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: center;
  color: var(--muted);
  font-size: 11px;
  margin-top: 22px;
  line-height: 1.8;
}
.prototype-ranking-rules {
  --ui-panel-raised: var(--surface);
}
.prototype-ranking-rules :deep(.ui-dialog-close) {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 0;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
}
@media (max-width: 600px) {
  .ranking-tabs,.period-filter { width:100%; }
  .ranking-tabs { margin-top:22px; }
  .ranking-board-heading {
    padding: 22px 16px;
  }
  .ranking-board-heading h2 {
    font-size: 20px;
  }
  .ranking-list {
    padding: 0 15px;
  }
  .ranking-row {
    gap: 12px;
    padding: 20px 0;
  }
  .rank-number {
    width: 23px;
    font-size: 18px;
  }
  .rank-profile h3 {
    font-size: 14px;
  }
  .rank-score strong {
    font-size: 21px;
  }
  .rank-portrait {
    width: 48px;
    height: 63px;
  }
  .character-rank {
    flex-wrap: wrap;
  }
  .rank-quote {
    display: none;
  }
  .rank-action {
    margin-left: 35px;
    width: calc(100% - 35px);
  }
  .my-ranking {
    padding: 19px 15px;
    gap: 10px;
  }
  .my-ranking strong {
    font-size: 13px;
  }
  .ranking-footnote {
    align-items: flex-start;
  }
}
</style>
