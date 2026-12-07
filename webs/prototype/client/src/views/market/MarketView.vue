<script setup lang="ts">
import { computed, ref } from "vue";
import {
  account,
  characters,
  openDialog,
  portrait,
} from "../../prototype/state";
import UiIcon from "@client/components/UiIcon.vue";
import PurchaseRequests from "../../components/PurchaseRequests.vue";
const filter = ref("全部角色");
const listings = computed(() =>
  !account.member
    ? []
    : characters.filter(
        (c) =>
          c.listing &&
          (filter.value !== "可购买" || c.listing === "sale") &&
          (filter.value !== "可共享" || c.listing === "share"),
      ),
);
</script>
<template>
  <div class="page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">A NEW CHAPTER BEGINS</p>
        <h1>让心动，开启新的篇章<span class="purple">.</span></h1>
        <p class="muted">遇见已经完全攻略的角色，即刻开始专属陪伴。</p>
      </div>
      <RouterLink to="/collection" class="button secondary"
        ><UiIcon name="store" :size="17" /> 管理我的角色</RouterLink
      >
    </div>
    <section v-if="!account.member" class="market-member-gate">
      <span class="gate-symbol"><UiIcon name="lock" :size="32" /></span>
      <p class="eyebrow gold-text">AIP PLUS / PLUS ×5</p>
      <h2>交易市场，会员专属</h2>
      <p>开通会员后，即可浏览市场中的角色，开启新的相遇。</p>
      <button class="button gold-button" @click="openDialog('membership')">
        查看会员权益 <UiIcon name="arrow" :size="17" />
      </button>
      <RouterLink to="/" class="text-button">先去发现公开角色</RouterLink>
    </section>
    <template v-else>
      <div class="market-explainer">
        <div>
          <UiIcon name="heart" /><span>好感度 <strong>100</strong></span>
        </div>
        <div><UiIcon name="check" /><span>角色功能全部解锁</span></div>
        <div><UiIcon name="shield" /><span>私密记忆各自独立</span></div>
      </div>
      <p class="notice">
        <UiIcon name="crown" :size="16" />
        {{
          account.member === "plusx5"
            ? "你已开通 PLUS ×5，可以浏览、购买、出售与共享角色。"
            : "你已开通 PLUS，可以浏览和购买角色；升级 PLUS ×5 后可出售和共享。"
        }}
      </p>
      <div class="section-title">
        <div class="filter-tabs">
          <button
            v-for="item in ['全部角色', '可购买', '可共享']"
            :key="item"
            :class="{ active: filter === item }"
            @click="filter = item"
          >
            {{ item }}
          </button>
        </div>
        
      </div>
      <div class="market-grid">
        <article v-for="c in listings" :key="c.id" class="market-card">
          <div class="market-image">
            <img :src="portrait(c.id)" :alt="c.name" /><span class="pill">{{
              c.listing === "sale" ? "出售" : "共享"
            }}</span
            ><span class="market-complete"
              ><UiIcon name="heart" :size="15" /> 100</span
            >
          </div>
          <div class="market-content">
            <div class="row-between">
              <h2>{{ c.name }}</h2>
              <span class="muted tiny">{{ c.occupation }}</span>
            </div>
            <button
              v-if="c.access === 'locked'"
              class="text-button request-purchase-button"
              @click="openDialog('purchase-request', c.id)"
            >
              向持有人申请购买 <UiIcon name="arrow" :size="14" />
            </button>
            <p class="muted">{{ c.quote }}</p>
            <div class="market-price">
              <div v-if="c.listing === 'sale'">
                <UiIcon name="coin" :size="19" /><strong>{{
                  c.price.toLocaleString()
                }}</strong
                ><span>星币</span>
              </div>
              <span v-else class="muted tiny">共享陪伴 · 使用自己的额度</span>
              <button
                class="button primary small"
                :disabled="c.access === 'owned'"
                @click="openDialog('trade', c.id)"
              >
                {{
                  c.access === "owned"
                    ? "我的挂牌"
                    : c.listing === "sale"
                      ? account.member
                        ? "了解并购买"
                        : "会员专属购买"
                      : "和 TA 聊聊"
                }}<UiIcon name="arrow" :size="16" />
              </button>
            </div>
          </div>
        </article>
      </div>
      <div v-if="!listings.length" class="empty-state">
        <UiIcon name="store" :size="35" />
        <h3>这个分类暂时没有角色</h3>
        <p>可以查看其他分类，或在私人角色中创建挂牌。</p>
      </div>
      <div class="market-note">
        <UiIcon name="book" :size="20" />
        <div>
          <h3>每一段新相遇，都保留自己的空间</h3>
          <p>
            购入或参与共享后好感度保持
            100，不继承原用户的聊天和记忆。聊天条数、图片道具与会员权益使用你自己的账号资源。申请购买不会立即获得互动资格。
          </p>
        </div>
      </div>
      <PurchaseRequests />
    </template>
  </div>
</template>

<style scoped>
.market-member-gate {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20px;
  text-align: center;
  padding: 64px 24px;
  border: 1px solid #66533a;
  border-radius: 18px;
  background:
    radial-gradient(ellipse at top, #4b35453d, transparent 70%), var(--surface);
}
.gate-symbol {
  display: grid;
  place-items: center;
  width: 76px;
  height: 76px;
  border-radius: 50%;
  background: #cfa56717;
  color: #e3c290;
}
.market-member-gate h2 {
  font-size: 28px;
}
.market-member-gate > p:not(.eyebrow) {
  color: var(--muted);
  font-size: 14px;
  line-height: 1.8;
}
@media (max-width: 600px) {
  .market-member-gate {
    padding: 40px 20px;
  }
  .market-member-gate h2 {
    font-size: 24px;
  }
}
</style>
