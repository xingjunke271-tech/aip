<script setup lang="ts">
import { computed, ref } from "vue";
import {
  account,
  currentMembership,
  membershipPeriods,
  membershipPlans,
  getMembershipBenefits,
  getMembershipPrice,
  type MembershipPeriod,
  type MembershipTier,
} from "../prototype/state";
import UiIcon from "@client/components/UiIcon.vue";

// 将用户选中的会员档位和周期交给弹窗完成开通。
defineEmits<{
  subscribe: [tier: MembershipTier, period: MembershipPeriod];
  viewCheckIn: [];
}>();
const period = ref<MembershipPeriod>(account.memberPeriod ?? "月卡");
const months = computed(
  () => membershipPeriods.find((item) => item.name === period.value)!.months,
);
const plans = computed(() =>
  membershipPlans.map((plan) => ({
    ...plan,
    ...getMembershipBenefits(plan.id, period.value),
    price: getMembershipPrice(plan.id, period.value),
    monthlyPrice: (
      getMembershipPrice(plan.id, period.value) / months.value
    ).toFixed(2),
  })),
);
const plusBenefits = computed(() =>
  getMembershipBenefits("plus", period.value),
);
const plusX5Benefits = computed(() =>
  getMembershipBenefits("plusx5", period.value),
);
</script>

<template>
  <div class="membership-options">
    <p class="membership-lead">选择适合你的陪伴节奏，让每一次对话都更尽兴。</p>
    <div v-if="currentMembership" class="membership-current">
      <UiIcon name="crown" :size="16" />
      当前会员：{{ currentMembership.name }} · {{ account.memberPeriod }}
    </div>

    <table class="membership-comparison">
      <caption>
        会员权益对比
      </caption>
      <thead>
        <tr>
          <th scope="col">权益</th>
          <th scope="col">普通用户</th>
          <th scope="col">PLUS</th>
          <th scope="col" class="membership-highlight">PLUS ×5</th>
        </tr>
      </thead>
      <tbody>
        <tr class="membership-quota-row">
          <th scope="row">每日聊天免费额度</th>
          <td>0 条</td>
          <td>{{ plusBenefits.dailyQuota }} 条</td>
          <td class="membership-highlight">
            {{ plusX5Benefits.dailyQuota }} 条
            <span class="quota-multiplier">5 倍</span>
          </td>
        </tr>
        <tr>
          <th scope="row">每日签到奖励</th>
          <td>聊天额度</td>
          <td>心动券</td>
          <td>5 倍心动券</td>
        </tr>
        <tr>
          <th scope="row">聊天模型</th>
          <td>固定模型</td>
          <td>模型自动容灾</td>
          <td>模型自动容灾</td>
        </tr>
        <tr>
          <th scope="row">回复优先级</th>
          <td>普通</td>
          <td>优先排队</td>
          <td>优先排队</td>
        </tr>
        <tr>
          <th scope="row">交易市场</th>
          <td class="muted">不开放</td>
          <td>浏览、购买</td>
          <td>浏览、买卖、共享</td>
        </tr>
        <tr>
          <th scope="row">星币提现</th>
          <td class="muted">不支持</td>
          <td class="muted">不支持</td>
          <td>支持</td>
        </tr>
      </tbody>
    </table>
    <p class="membership-comparison-note">
      交易市场仅限会员浏览，出售、共享角色和星币提现需 PLUS
      ×5。两档模型及回复优先级相同。
    </p>
    <p class="membership-comparison-note">
      签到以 7 天为一轮，第 3、7 天有额外奖励；具体奖励在签到页查看。
    </p>
    <button class="text-button" @click="$emit('viewCheckIn')">
      查看签到奖励 <UiIcon name="arrow" :size="14" />
    </button>

    <div class="membership-periods" role="group" aria-label="会员购买周期">
      <button
        v-for="item in membershipPeriods"
        :key="item.name"
        :class="{ active: period === item.name }"
        :aria-pressed="period === item.name"
        @click="period = item.name"
      >
        {{ item.name }}<span>{{ item.duration }}</span>
      </button>
    </div>

    <div class="membership-plan-cards">
      <article
        v-for="plan in plans"
        :key="plan.id"
        :class="[
          'membership-plan',
          { 'membership-plan-x5': plan.id === 'plusx5' },
        ]"
      >
        <div class="membership-plan-heading">
          <h3>{{ plan.name }}</h3>
          <span v-if="plan.id === 'plusx5'" class="quota-multiplier"
            >5 倍赠送</span
          >
        </div>
        <p>{{ plan.description }}</p>
        <div class="membership-plan-quota">
          <strong>{{ plan.dailyQuota }}</strong
          ><span>条 / 天 · 免费聊天额度</span>
        </div>
        <div class="membership-ticket-benefits">
          <span
            ><UiIcon name="gift" :size="15" />
            {{
              plan.id === "plusx5"
                ? "签到享 5 倍心动券"
                : "签到领取心动券"
            }}</span
          >
          <span><UiIcon name="spark" :size="15" /> 连续签到享额外奖励</span>
          <span
            ><UiIcon name="store" :size="15" /> 交易市场 ·
            {{
              plan.id === "plusx5" ? "可浏览、购买、出售与共享" : "可浏览与购买"
            }}</span
          >
        </div>
        <p class="membership-price">
          <strong>¥{{ plan.price }}</strong
          ><span> / {{ period.replace("卡", "") }}</span>
        </p>
        <p class="membership-price-note">
          {{
            months === 1
              ? "按月开通，手动续费"
              : `一次支付 ¥${plan.price}，折合 ¥${plan.monthlyPrice}/月`
          }}
        </p>
        <button
          :class="[
            'button',
            'full-width',
            plan.id === 'plusx5' ? 'gold-button' : 'primary',
          ]"
          :disabled="account.member === 'plusx5' && plan.id === 'plus'"
          @click="$emit('subscribe', plan.id, period)"
        >
          {{
            account.member === "plusx5" && plan.id === "plus"
              ? "已享有 PLUS ×5"
              : `${account.member === plan.id ? "续费" : account.member === "plus" ? "升级" : "开通"} ${plan.name} · ${period}`
          }}
        </button>
      </article>
    </div>
    <p class="membership-fineprint">
      两档均手动续费，不自动扣费。每日聊天额度与普通用户签到获得的额度在当地次日
      00:00 过期，购买条数永久有效。
      签到奖励需手动领取，不随开通到账；心动券永久有效。价格为人民币整期售价。
      统一使用星币；赠送星币仅限平台商品。角色出售收入与共享分红可提现，且需
      PLUS ×5，充值与赠送不可直接提现。
    </p>
  </div>
</template>

<style scoped>
.membership-plan .membership-price {
  margin-bottom: 4px;
}
.membership-price strong {
  color: var(--text);
  font-size: 30px;
  font-weight: 600;
}
.membership-plan .membership-price-note {
  min-height: 30px;
  margin-bottom: 12px;
  font-size: 11px;
  line-height: 1.5;
}
</style>
