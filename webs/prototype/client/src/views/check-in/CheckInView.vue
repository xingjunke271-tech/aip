<script setup lang="ts">
import { computed } from "vue";
import {
  account,
  checkIn,
  checkInCycleDay,
  currentMembership,
  getMembershipBenefits,
  openDialog,
  signedToday,
} from "../../prototype/state";
import {
  describeCheckInReward,
  getCheckInReward,
  type CheckInTier,
} from "../../prototype/checkInRewards";
import UiIcon from "@client/components/UiIcon.vue";

const tiers = [
  { id: "free", name: "普通用户" },
  { id: "plus", name: "PLUS" },
  { id: "plusx5", name: "PLUS ×5" },
] as const;
const tier = computed(() => account.member ?? "free");
const completed = computed(() =>
  signedToday.value ? checkInCycleDay.value : checkInCycleDay.value - 1,
);
// 读取对应身份的签到规则，当前会员保留开通时的权益快照。
function benefitsFor(id: CheckInTier) {
  return currentMembership.value?.id === id
    ? currentMembership.value
    : getMembershipBenefits(
        id === "free" ? "plus" : id,
        account.memberPeriod ?? "月卡",
      );
}
// 展示指定周期日按当前套餐可领取的总奖励。
function rewardsFor(id: CheckInTier, day: number) {
  return describeCheckInReward(getCheckInReward(id, day, benefitsFor(id)));
}
const todayRewards = computed(() =>
  signedToday.value && account.lastCheckIn
    ? describeCheckInReward(account.lastCheckIn.reward)
    : rewardsFor(tier.value, checkInCycleDay.value),
);
const receiptTier = computed(
  () =>
    tiers.find(
      (item) =>
        item.id ===
        (signedToday.value ? account.lastCheckIn?.tier : tier.value),
    )!.name,
);
</script>

<template>
  <div class="page checkin-page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">SMALL JOYS, EVERY DAY</p>
        <h1>每天靠近一点<span class="purple">.</span></h1>
        <p class="muted">让每一次到来，都有一份小小的期待。</p>
      </div>
      <RouterLink to="/account" class="text-button"
        >我的背包 <UiIcon name="arrow" :size="16"
      /></RouterLink>
    </div>

    <section class="checkin-hero" aria-label="今日签到">
      <div class="checkin-orbit"><UiIcon name="gift" :size="42" /></div>
      <div class="checkin-today">
        <span class="pill">{{ receiptTier }} · {{ account.quotaDate }}</span>
        <h2>
          {{ signedToday ? "今天的心意，已收下" : "今天的小幸运，等你领取" }}
        </h2>
        <p>
          本轮第 <strong>{{ checkInCycleDay }}</strong> 天 ·
          {{ signedToday ? "已完成签到" : "每天一次，亲手领取" }}
        </p>
        <div class="reward-chips">
          <span v-for="reward in todayRewards" :key="reward">{{ reward }}</span>
        </div>
      </div>
      <button
        class="button primary checkin-claim"
        :disabled="signedToday"
        @click="checkIn"
      >
        <UiIcon :name="signedToday ? 'check' : 'gift'" :size="18" />{{
          signedToday ? "今日已签到" : "领取今日奖励"
        }}
      </button>
    </section>

    <section class="checkin-cycle" aria-labelledby="cycle-heading">
      <div class="section-title">
        <h2 id="cycle-heading">七天，把心意慢慢攒满</h2>
        <span class="muted">本轮已签 {{ completed }} / 7 天</span>
      </div>
      <div class="checkin-days">
        <article
          v-for="day in 7"
          :key="day"
          :class="[
            'checkin-day',
            {
              today: day === checkInCycleDay,
              claimed: day <= completed,
              milestone: day === 3 || day === 7,
            },
          ]"
        >
          <div class="day-top">
            <strong>第 {{ day }} 天</strong
            ><UiIcon v-if="day <= completed" name="check" :size="15" />
          </div>
          <span class="day-symbol"
            ><UiIcon
              :name="day === 7 ? 'gift' : day === 3 ? 'spark' : 'heart'"
              :size="26"
          /></span>
          <span v-if="day === 3 || day === 7" class="day-special">{{
            day === 3 ? "基础奖励 ×2" : "额外专属礼物"
          }}</span>
          <div class="day-rewards">
            <span v-for="reward in rewardsFor(tier, day)" :key="reward">{{
              reward
            }}</span>
          </div>
          <span class="day-state">{{
            day <= completed
              ? "已签到"
              : day === checkInCycleDay
                ? "今天可领"
                : "连续签到解锁"
          }}</span>
        </article>
      </div>
      <p class="tiny muted">
        奖励按当前身份预览，已领取的奖励以记录为准。完成第 7 天后，下一天从第 1
        天重新开始。
      </p>
    </section>

    <section class="checkin-reward-section" aria-labelledby="rewards-heading">
      <div class="section-title">
        <h2 id="rewards-heading">每一份心意，都写在这里</h2>
        <button class="text-button" @click="openDialog('membership')">
          会员权益 <UiIcon name="arrow" :size="15" />
        </button>
      </div>
      <div class="checkin-tier-grid">
        <article
          v-for="item in tiers"
          :key="item.id"
          :class="['checkin-tier', { selected: item.id === tier }]"
        >
          <div class="row-between">
            <h3>{{ item.name }}</h3>
            <span v-if="item.id === tier" class="pill">当前身份</span>
          </div>
          <dl>
            <div>
              <dt>每日签到</dt>
              <dd>
                <span v-for="reward in rewardsFor(item.id, 1)" :key="reward">{{
                  reward
                }}</span>
              </dd>
            </div>
            <div>
              <dt>连续第 3 天 · 额外送</dt>
              <dd>
                <span v-for="reward in rewardsFor(item.id, 1)" :key="reward">{{
                  reward
                }}</span>
              </dd>
            </div>
            <div>
              <dt>连续第 7 天 · 额外送</dt>
              <dd>
                {{
                  item.id === "free"
                    ? "暖心咖啡"
                    : item.id === "plus"
                      ? "心动巧克力"
                      : "时光音乐盒"
                }}
                ×1
              </dd>
            </div>
          </dl>
        </article>
      </div>
    </section>
    <section class="checkin-rules">
      <h3><UiIcon name="book" :size="18" /> 签到说明</h3>
      <ul>
        <li>
          按账号时区 {{ account.timezone }}，每天 00:00
          开启新一天；每天只能签到一次。
        </li>
        <li>
          连续 7 天为一轮，漏签后从第 1 天重新累计，暂不支持补签。第 3、7
          天加赠与当日基础奖励叠加。
        </li>
        <li>
          奖励按领取时的身份发放，三档互不叠加。同日开通或升级会员不重复领取、不补签到差额。
        </li>
        <li>
          普通用户签到聊天额度在次日 00:00 失效。PLUS / PLUS ×5 每天
          {{ benefitsFor("plus").dailyQuota }} /
          {{ benefitsFor("plusx5").dailyQuota }} 条聊天额度独立发放，无需签到。
        </li>
        <li>
          心动券永久有效。第 7
          天礼物直接放入背包。
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.checkin-page {
  max-width: 1280px;
}
.page-heading .muted {
  margin-top: 12px;
}
.checkin-hero {
  display: flex;
  align-items: center;
  gap: 24px;
  padding: 32px;
  margin: 28px 0 36px;
  border: 1px solid #58436c;
  border-radius: 18px;
  background:
    radial-gradient(ellipse at top right, #64457255, transparent 65%),
    linear-gradient(120deg, #272032, #1b1723);
}
.checkin-orbit {
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: 86px;
  height: 86px;
  border: 1px solid #84639366;
  border-radius: 50%;
  color: var(--purple);
  box-shadow: 0 0 0 12px #a584c308;
}
.checkin-today {
  flex: 1;
}
.checkin-today h2 {
  margin: 16px 0 10px;
  font-size: 25px;
}
.checkin-today p {
  font-size: 12px;
  color: var(--muted);
}
.checkin-today strong {
  color: var(--text);
}
.reward-chips {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 18px;
}
.reward-chips span {
  border: 1px solid #b49bcd44;
  color: #e5d2f6;
  padding: 8px 12px;
  font-size: 13px;
  border-radius: 8px;
  background: #bda0e00c;
}
.checkin-days {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 10px;
  margin: 20px 0 14px;
}
.checkin-day {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 220px;
  padding: 16px 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
}
.checkin-day.today {
  border-color: var(--purple);
  background: #b49bcd14;
}
.checkin-day.claimed .day-state {
  color: var(--purple);
}
.day-top {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
}
.day-top svg {
  color: var(--purple);
}
.day-symbol {
  color: #ad8dca;
  text-align: center;
  margin: 5px 0;
}
.milestone .day-symbol,
.day-special {
  color: var(--gold);
}
.day-special {
  font-size: 10px;
  text-align: center;
}
.day-rewards {
  display: grid;
  gap: 7px;
  font-size: 11px;
  text-align: center;
  line-height: 1.5;
}
.day-state {
  margin-top: auto;
  text-align: center;
  color: var(--muted);
  font-size: 10px;
  padding-top: 10px;
}
.checkin-reward-section {
  margin-top: 36px;
}
.checkin-tier-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
  margin-top: 20px;
}
.checkin-tier {
  padding: 22px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
}
.checkin-tier.selected {
  border-color: #857099;
}
.checkin-tier h3 {
  font-size: 17px;
}
.checkin-tier .pill {
  font-size: 10px;
}
dl {
  margin: 20px 0 0;
}
dl > div + div {
  padding-top: 16px;
  margin-top: 16px;
  border-top: 1px solid var(--border);
}
dt {
  color: var(--muted);
  font-size: 11px;
  margin-bottom: 8px;
}
dd {
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  font-size: 13px;
}
.checkin-rules {
  margin-top: 30px;
  padding: 24px;
  border: 1px solid var(--border);
  border-radius: 14px;
}
.checkin-rules h3 {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
}
.checkin-rules ul {
  margin: 16px 0 0;
  padding-left: 18px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.9;
}
.checkin-rules li + li {
  margin-top: 7px;
}
@media (max-width: 1100px) {
  .checkin-days {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .checkin-orbit {
    display: none;
  }
}
@media (max-width: 700px) {
  .checkin-hero {
    align-items: stretch;
    flex-direction: column;
    padding: 22px;
    gap: 22px;
  }
  .checkin-today h2 {
    font-size: 22px;
  }
  .checkin-days {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .checkin-day:last-child {
    grid-column: 1 / -1;
    min-height: auto;
  }
  .checkin-tier-grid {
    grid-template-columns: 1fr;
  }
  .checkin-cycle .section-title {
    align-items: flex-start;
    gap: 8px;
    flex-direction: column;
  }
  .section-title h2 {
    font-size: 18px;
  }
  .checkin-rules {
    padding: 20px;
  }
}
</style>
