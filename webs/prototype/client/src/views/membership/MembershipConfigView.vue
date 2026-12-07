<script setup lang="ts">
import { computed, reactive, ref, toRaw } from "vue";
import {
  membershipBenefitConfig,
  membershipPeriods,
  membershipPlans,
  publishMembershipBenefits,
  type MembershipPeriod,
} from "../../prototype/membershipConfig";
import { openDialog } from "../../prototype/state";
import UiIcon from "@client/components/UiIcon.vue";
import {
  mediaTicketCosts,
  mediaTicketUses,
  publishMediaTicketCosts,
} from "../../prototype/mediaTicketConfig";

const period = ref<MembershipPeriod>("月卡");
const draft = reactive(structuredClone(toRaw(membershipBenefitConfig)));
const selected = computed(() => draft[period.value]);
const result = ref("");
const failed = ref(false);
const costDraft = reactive({ ...mediaTicketCosts });
const costResult = ref("");
const costFailed = ref(false);

// 单独发布媒体消耗配置，客户端展示与下一笔图片任务同步读取。
function saveCosts() {
  const error = publishMediaTicketCosts(costDraft);
  costFailed.value = !!error;
  costResult.value =
    error ?? "消耗配置已发布；新任务使用新数量，已提交任务保持原消耗。";
}
// 丢弃尚未发布的媒体消耗编辑。
function resetCosts() {
  Object.assign(costDraft, mediaTicketCosts);
  costResult.value = "已恢复已发布消耗配置。";
  costFailed.value = false;
}

// 保存全部周期的价格与权益，并反馈校验结果。
function save() {
  const error = publishMembershipBenefits(draft);
  failed.value = !!error;
  result.value =
    error ?? "配置已发布，可查看客户端权益；已有背包数量不会被改写。";
}
// 丢弃未发布的编辑，恢复当前已发布配置。
function reset() {
  Object.assign(draft, structuredClone(toRaw(membershipBenefitConfig)));
  result.value = "已恢复已发布配置。";
  failed.value = false;
}
</script>

<template>
  <div class="page membership-config-page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">MEMBERSHIP BENEFITS</p>
        <h1>会员套餐与心动券<span class="purple">.</span></h1>
        <p class="muted">
          配置套餐价格、每日聊天额度、签到心动券与通用券消耗，发布后同步到客户端。
        </p>
      </div>
      <RouterLink to="/account" class="button secondary"
        >返回客户端 <UiIcon name="arrow" :size="16"
      /></RouterLink>
    </div>
    <div class="membership-periods" role="group" aria-label="配置套餐周期">
      <button
        v-for="item in membershipPeriods"
        :key="item.name"
        :aria-pressed="period === item.name"
        :class="{ active: period === item.name }"
        @click="period = item.name"
      >
        {{ item.name }}<span>{{ item.duration }}</span>
      </button>
    </div>
    <div class="benefit-config-grid">
      <section
        v-for="plan in membershipPlans"
        :key="plan.id"
        class="benefit-config-card"
      >
        <h2>
          {{ plan.name }} <span class="muted">{{ period }}</span>
        </h2>
        <label class="form-label">
          {{ plan.name }} {{ period }}售价（人民币元）
          <input
            v-model.number="selected.prices[plan.id]"
            type="number"
            min="1"
            step="1"
          />
        </label>
        <p class="tiny muted">
          整期价格按整元配置，两档独立定价，不按五倍计算。
        </p>
        <label class="form-label">
          {{ plan.name }} 每日聊天条数
          <input
            v-if="plan.id === 'plus'"
            v-model.number="selected.dailyChatQuota"
            type="number"
            min="0"
            step="1"
          />
          <input
            v-else
            :value="selected.dailyChatQuota * 5"
            type="number"
            readonly
          />
        </label>
        <p class="tiny muted">
          {{
            plan.id === "plusx5"
              ? "自动按同周期 PLUS 的 5 倍计算。"
              : "设置基础条数，PLUS ×5 自动同步。"
          }}
        </p>
        <label class="form-label"
          >{{ plan.name }} 每日签到心动券（张）<input
            v-if="plan.id === 'plus'"
            v-model.number="selected.dailyCheckInTickets"
            type="number"
            min="0"
            step="1" /><input
            v-else
            :value="selected.dailyCheckInTickets * 5"
            type="number"
            readonly
        /></label>
      </section>
    </div>
    <p class="notice">
      普通用户自动日额度为 0，签到领 6 条；PLUS / PLUS ×5
      每日聊天额度为基础数及其 5 倍。 签到心动券默认 2 /
      10，均手动签到发放；开通不发签到奖励。 第 3 天额外加赠一份基础签到奖励，第
      7 天额外赠送对应身份的礼物。 数量可设为
      0。普通用户使用固定模型。两档会员均享受优先排队和模型自动容灾，出售角色仅限 PLUS ×5。
    </p>
    <div class="benefit-config-actions">
      <button class="button primary" @click="save">保存并发布配置</button>
      <button class="button secondary" @click="reset">恢复已发布配置</button>
      <button class="text-button" @click="openDialog('membership')">
        查看客户端权益 <UiIcon name="arrow" :size="16" />
      </button>
    </div>
    <p
      v-if="result"
      :class="['notice', { 'config-error': failed }]"
      role="status"
    >
      {{ result }}
    </p>
    <section class="media-cost-config">
      <h2>心动券消耗配置</h2>
      <p class="muted">全账号、全会员档位共用以下规则，消耗与聊天额度独立。</p>
      <div class="benefit-config-grid">
        <label v-for="use in mediaTicketUses" :key="use.id" class="form-label">
          {{ use.name }} · {{ use.unit }}消耗（张）
          <input
            v-model.number="costDraft[use.id]"
            type="number"
            min="1"
            step="1"
          />
        </label>
      </div>
      <p class="notice">
        消耗须为正整数。视频按每条 5 秒、720P 配置；通话按每 10 分钟配置。不足
        10
        分钟按实际时长结算，心动券向上取整。
      </p>
      <div class="benefit-config-actions">
        <button class="button primary" @click="saveCosts">发布消耗配置</button>
        <button class="button secondary" @click="resetCosts">
          恢复消耗配置
        </button>
      </div>
      <p
        v-if="costResult"
        :class="['notice', { 'config-error': costFailed }]"
        role="status"
      >
        {{ costResult }}
      </p>
    </section>
  </div>
</template>

<style scoped>
.membership-config-page {
  max-width: 1100px;
}
.membership-config-page > .membership-periods {
  margin-top: 24px;
}
.benefit-config-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}
.benefit-config-card {
  padding: 24px;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--surface);
}
.benefit-config-card h2 {
  margin-bottom: 20px;
  font-size: 20px;
}
.benefit-config-card h2 span {
  font-size: 12px;
  margin-left: 8px;
}
.benefit-config-card input[readonly] {
  opacity: 0.6;
}
.benefit-config-card .tiny {
  margin-top: -6px;
}
.benefit-config-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin: 22px 0;
}
.config-error {
  color: #ffb2c1;
}
.media-cost-config {
  margin-top: 36px;
  padding-top: 28px;
  border-top: 1px solid var(--border);
}
.media-cost-config > p {
  margin: 12px 0 20px;
}
@media (max-width: 700px) {
  .benefit-config-grid {
    grid-template-columns: 1fr;
  }
  .benefit-config-card {
    padding: 18px;
  }
}
</style>
