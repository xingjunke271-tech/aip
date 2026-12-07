<script setup lang="ts">
import UserAvatar from "../../components/UserAvatar.vue";
import CollectionView from "../collection/CollectionView.vue";
import { computed, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { logoutPreview } from "../../prototype/auth";
import {
  account,
  signedToday,
  currentMembership,
  giftCatalog,
  dialog,
  openDialog,
  orders,
} from "../../prototype/state";
import UiIcon from "@client/components/UiIcon.vue";

import RuleHint from "@client/components/RuleHint.vue";
import {
  mediaTicketPrice,
  mediaTicketCosts,
} from "../../prototype/mediaTicketConfig";
const localTab = ref("我的背包");
const route = useRoute();
const router = useRouter();
const tab = computed(() => route.query.tab === "album" ? "心动相册" : localTab.value);
// 将相册选项卡保留在地址中，支持从聊天直接进入。
function selectTab(item: string) {
  if (item === tab.value) return;
  localTab.value = item;
  const query = { ...route.query };
  delete query.character;
  if (item === "心动相册") query.tab = "album";
  else delete query.tab;
  void router.replace({ query });
}
// 退出当前原型账号并关闭未完成的弹窗。
function logout() {
  dialog.value = null;
  logoutPreview();
  router.replace("/login");
}
</script>
<template>
  <div class="page">
    <div class="account-heading">
      <UserAvatar class="large-avatar" />
      <div>
        <p class="eyebrow">MY LITTLE UNIVERSE</p>
        <h1>晚上好，{{ account.nickname }}<span class="purple">.</span></h1>
        <p class="profile-signature">
          {{ account.signature || "还没有填写个人签名" }}
        </p>
        <RouterLink to="/account/profile" class="text-button"
          >编辑个人资料</RouterLink
        >
      </div>
      <RouterLink to="/check-in" class="button secondary">
        <UiIcon name="gift" :size="17" />{{
          signedToday ? "查看签到记录" : "每日签到"
        }}
      </RouterLink>
    </div>

    <section class="account-stats wallet-overview">
      <article>
        <span class="stat-label"
          ><UiIcon name="diamond" /> 星币<RuleHint label="星币"
            ><p>显示可用总额，已包含可提现部分，不要将两张卡片相加。</p>
            <p>充值可用于平台消费和角色交易；签到等赠送额度仅用于平台商品。</p>
            <p>
              消费优先扣赠送、普通余额，最后扣可提现收入；冻结中的星币不能使用。
            </p></RuleHint
          ></span
        ><strong
          >{{ account.coins.toLocaleString() }}<small>星币</small></strong
        >
        <div class="wallet-actions">
          <button class="text-button" @click="openDialog('recharge')">
            充值 <UiIcon name="arrow" :size="14" />
          </button>
        </div>
      </article>
      <article>
        <span class="stat-label"
          ><UiIcon name="coin" /> 可提现星币<RuleHint label="可提现星币"
            ><p>角色出售收入与共享分红的剩余额度可提现，属于星币总余额的一部分。</p>
            <p>
              申请需 PLUS
              ×5；充值、赠送不可提现；共享分红可提现。使用可提现收入消费会减少此额度。
            </p>
            <p>
              提交后冻结申请金额；手续费为 5%，失败不收取。
            </p></RuleHint
          ></span
        >
        <strong
          >{{ account.withdrawableCoins.toLocaleString()
          }}<small>星币</small></strong
        >
        <div class="wallet-actions">
          <button class="text-button" @click="openDialog('withdraw')">
            提现 <UiIcon name="arrow" :size="14" />
          </button>
        </div>
      </article>
      <article>
        <span class="stat-label"
          ><UiIcon name="spark" /> 心动券<RuleHint label="心动券"
            ><p>
              永久有效，可通过签到等奖励获得，或按
              {{ mediaTicketPrice }} 星币／张购买。
            </p>
            <p>
              图片 {{ mediaTicketCosts.image }} 张／次；AI 语音
              {{ mediaTicketCosts.voice }} 张／条；5 秒视频
              {{ mediaTicketCosts.video }} 张／条；通话
              {{ mediaTicketCosts.call }} 张／10 分钟。消耗以后端配置为准。
            </p>
            <p>
              用户发送语音不扣券。AI
              语音仅扣券，不扣聊天额度；券不足转文字时按文字聊天计费。
            </p></RuleHint
          ></span
        ><strong
          >{{ account.mediaTickets.toLocaleString() }}<small>张</small></strong
        ><button class="text-button" @click="openDialog('buy-tickets')">
          购买心动券 <UiIcon name="arrow" :size="14" />
        </button>
      </article>
      <article>
        <span class="stat-label"
          ><UiIcon name="chat" /> 聊天额度<RuleHint label="聊天额度"
            ><p>
              当前每日 {{ account.free + account.memberQuota }} 条，永久
              {{ account.purchased }} 条。
            </p>
            <p>
              签到及会员每日额度在账号时区次日 00:00 失效；购买额度永久有效，1
              星币兑换 2 条。
            </p>
            <p>
              先扣签到额度，再扣会员每日额度，最后扣购买额度。开始输出文字回复扣
              1 条，未输出的失败不扣。
            </p></RuleHint
          ></span
        ><strong
          >{{ account.free + account.memberQuota + account.purchased
          }}<small>条</small></strong
        ><button class="text-button" @click="openDialog('buy-messages')">
          购买聊天额度 <UiIcon name="arrow" :size="14" />
        </button>
      </article>
    </section>
    <details class="wallet-rules">
      <summary>钱包说明</summary>
      <p>
        统一使用星币。角色出售收入与共享分红可提现，且需 PLUS
        ×5；充值、赠送不可提现；共享分红可提现。赠送额度仅用于平台商品。冻结金额可在提现弹窗查看。
      </p>
    </details>
    <section class="membership-banner">
      <div class="membership-symbol"><UiIcon name="crown" :size="36" /></div>
      <div>
        <span class="eyebrow gold-text"
          >AIP {{ currentMembership?.name ?? "PLUS / PLUS ×5" }}</span
        >
        <h2>
          {{
            account.member
              ? `已开通 ${currentMembership?.name} · ${account.memberPeriod}`
              : "更细腻的回应，更从容的陪伴"
          }}
        </h2>
        <p>模型自动容灾 · 优先排队 · 会员可购买，PLUS ×5 可出售和共享</p>
        <p>
          {{
            currentMembership
              ? `每日聊天免费额度 ${currentMembership.dailyQuota} 条`
              : "每日聊天额度 50 / 250 条，签到领取更多心动奖励"
          }}
        </p>
        <RouterLink to="/check-in" class="text-button"
          >查看七日签到奖励 <UiIcon name="arrow" :size="14"
        /></RouterLink>
      </div>
      <button class="button gold-button" @click="openDialog('membership')">
        {{ account.member ? "管理会员" : "对比会员权益" }}
        <UiIcon name="arrow" :size="16" />
      </button>
    </section>
    <div id="account-content-tabs" class="filter-tabs section-tabs">
      <button
        v-for="item in ['我的背包', '我的角色', '心动相册', '订单记录', '偏好与反馈']"
        :key="item"
        :class="{ active: tab === item }"
        @click="selectTab(item)"
      >
        {{ item }}
      </button>
    </div>
    <section v-if="tab === '我的背包'" class="inventory-grid">
      <article
        v-for="gift in giftCatalog"
        :key="gift.id"
        class="inventory-card"
      >
        <span
          class="gift-symbol inventory-gift-symbol"
          :style="{ '--gift-color': gift.color }"
          >{{ gift.symbol }}</span
        >
        <div>
          <h3>
            {{ gift.name }} <span>× {{ account.gifts[gift.id] }}</span>
          </h3>
          <p>好感度 +{{ gift.growth }} · {{ gift.price }} 星币 / 件</p>
          <button
            class="text-button"
            @click="dialog = { kind: 'buy-gift', giftId: gift.id }"
          >
            购买 1 件 <UiIcon name="coin" :size="14" />
          </button>
          <RouterLink to="/chat" class="text-button"
            >选择角色赠送 <UiIcon name="arrow" :size="15"
          /></RouterLink>
        </div>
      </article>
    </section>
    <CollectionView v-else-if="tab === '我的角色' || tab === '心动相册'" :embedded-tab="tab === '我的角色' ? '私人角色' : '心动相册'" />
    <section v-else-if="tab === '订单记录'" class="orders-panel">
      <div v-if="!orders.length" class="empty-state">
        <UiIcon name="book" :size="32" />
        <h3>还没有交易记录</h3>
        <p>测试充值、角色交易与提现记录会显示在这里。</p>
      </div>
      <div v-for="order in orders" :key="order.id" class="order-row">
        <span class="order-symbol"><UiIcon name="coin" /></span>
        <div>
          <strong>{{ order.title }}</strong>
          <p>{{ order.status }}</p>
          <p v-if="order.funding" class="order-funding">{{ order.funding }}</p>
        </div>
        <span>{{ order.amount }}</span>
      </div>
    </section>
    <section v-else class="preferences">
      <div>
        <label for="account-language">语言</label>
        <select id="account-language" v-model="account.language" class="language-select">
          <option value="zh-CN">简体中文</option>
          <option value="zh-TW">繁體中文</option>
          <option value="en">English</option>
          <option value="ja">日本語</option>
          <option value="ko">한국어</option>
        </select>
      </div>
      <div>
        <span>账号时区</span
        ><strong>Asia/Shanghai <small>首次设置后锁定</small></strong>
      </div>
      <div>
        <span>意见与建议</span
        ><button class="text-button" @click="openDialog('feedback')">
          提交反馈 <UiIcon name="arrow" :size="15" />
        </button>
      </div>
    </section>
    <div class="account-session">
      <button class="logout-button" @click="logout">
        <UiIcon name="logout" :size="18" />退出登录
      </button>
    </div>
  </div>
</template>

<style scoped>
.language-select {
  padding: 9px 32px 9px 12px;
  border: 1px solid #574661;
  border-radius: 9px;
  background-color: #251e2e;
  color: #eee5f5;
  font: inherit;
  cursor: pointer;
  max-width: 60%;
}
.language-select:focus-visible {
  outline: 2px solid #c19be0;
  outline-offset: 2px;
}
.account-session {
  margin-top: 28px;
  padding-top: 20px;
  border-top: 1px solid #ffffff0a;
  display: flex;
  justify-content: center;
}
.logout-button {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  gap: 9px;
  width: min(100%, 320px);
  min-height: 46px;
  padding: 12px 20px;
  border: 1px solid #ffffff0d;
  border-radius: 12px;
  background: #ffffff03;
  color: #b8aaba;
  font-size: 13px;
  transition: background 0.2s, color 0.2s;
}
.logout-button:hover {
  background: #c494ac0d;
  color: #e2b5c6;
}
.logout-button:focus-visible {
  outline: 2px solid #bc9ed7;
  outline-offset: 3px;
}
.logout-button:active {
  background: #c494ac18;
}
.wallet-overview article {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  min-height: 126px;
}
.wallet-overview .wallet-actions,
.wallet-overview article > .text-button {
  margin-top: auto;
  margin-bottom: 0;
}
.wallet-overview {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}
.wallet-overview article {
  padding: 14px 16px;
  min-width: 0;
}
.wallet-overview article:first-child {
  background: linear-gradient(115deg, #30223f, #211b2c);
  border-color: #685078;
}
.wallet-overview article strong {
  font-size: 27px;
  margin: 10px 0;
  line-height: 1.1;
}
.wallet-overview .stat-label {
  font-size: 12px;
}
.wallet-overview .tiny {
  font-size: 10px;
  line-height: 1.5;
}
.wallet-actions {
  display: flex;
  gap: 8px;
  margin: 0 0 5px;
}
.wallet-overview .text-button {
  padding: 4px 0;
  min-height: 28px;
  font-size: 12px;
  background: none;
  border: 0;
}
@media (max-width: 600px) {
  .wallet-overview {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .wallet-overview article {
    padding: 12px !important;
  }
  .wallet-overview article strong {
    font-size: 24px;
    margin: 8px 0;
  }
  .wallet-overview .stat-label svg {
    width: 16px;
    height: 16px;
  }
}
.account-collection {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 20px;
  margin: 24px 0;
  border: 1px solid #55415e;
  border-radius: 16px;
  background: linear-gradient(110deg, #302239, #201b27);
}
.account-collection > div {
  flex: 1;
}
.account-collection strong {
  font-size: 18px;
}
.account-collection p {
  margin-top: 6px;
  color: var(--muted);
  font-size: 12px;
}
.collection-icon {
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  border-radius: 14px;
  background: #76578333;
  color: #d4acee;
}
.account-stats {
  gap: 12px;
}
.membership-banner {
  padding: 22px;
}
.wallet-rules summary {
  cursor: pointer;
}
@media (max-width: 600px) {
  .account-collection {
    margin: 18px 0;
    padding: 16px;
  }
  .account-stats article {
    padding: 16px;
  }
  .membership-banner {
    padding: 18px;
  }
  .section-tabs {
    gap: 8px;
  }
}
.profile-signature {
  color: var(--muted);
  margin: 8px 0;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.account-heading > div {
  min-width: 0;
}
.account-heading h1 {
  overflow-wrap: anywhere;
}
.wallet-rules {
  margin: 14px 0;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.8;
}
.order-funding {
  color: var(--gold);
}
.order-row > span:last-child {
  flex: 0 0 auto;
  max-width: 120px;
  text-align: right;
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.order-row > div {
  min-width: 0;
}
</style>
