<script setup lang="ts">
import { computed, ref } from "vue";
import {
  account,
  findCharacter,
  purchaseRequests,
  processPurchaseRequest,
  openDialog,
} from "../prototype/state";
const props = defineProps<{ characterId?: string }>();
const direction = ref("sent");
const confirming = ref<number | null>(null);
const rows = computed(() =>
  purchaseRequests.filter((r) =>
    props.characterId
      ? r.characterId === props.characterId && !r.incoming
      : direction.value === "received"
        ? r.incoming
        : !r.incoming,
  ),
);
const labels = {
  pending: "等待持有人处理",
  accepted: "已同意 · 待买方付款",
  rejected: "持有人已拒绝",
  withdrawn: "已撤回",
  completed: "交易完成",
  unavailable: "已失效 · 归属发生变化",
};
// 确认付款后结束确认状态，失败时保留当前申请以便重试。
function pay(id: number) {
  if (processPurchaseRequest(id, "pay")) confirming.value = null;
}
</script>
<template>
  <section class="purchase-requests">
    <div v-if="!characterId" class="section-title">
      <h2>交易申请</h2>
      <div class="filter-tabs">
        <button
          :class="{ active: direction === 'sent' }"
          @click="direction = 'sent'"
        >
          我发出的</button
        ><button
          :class="{ active: direction === 'received' }"
          @click="direction = 'received'"
        >
          我收到的
        </button>
      </div>
    </div>
    <p v-if="!rows.length" class="empty-state">暂无申请记录</p>
    <article
      v-for="request in rows"
      :key="request.id"
      class="purchase-request-row"
    >
      <div>
        <strong
          >{{ findCharacter(request.characterId)?.name }} ·
          {{ request.amount }} 星币</strong
        >
        <p>{{ request.note || "希望申请购买该私人伴侣" }}</p>
        <small>{{ labels[request.status] }}</small>
        <div class="request-actions" v-if="request.status === 'pending'">
          <template v-if="request.incoming"
            ><button
              v-if="account.member !== 'plusx5'"
              class="button secondary"
              @click="openDialog('membership')"
            >
              开通 PLUS ×5 后处理</button
            ><template v-else
              ><button
                class="button primary"
                @click="processPurchaseRequest(request.id, 'accept')"
              >
                同意出价</button
              ><button
                class="text-button"
                @click="processPurchaseRequest(request.id, 'reject')"
              >
                拒绝申请
              </button></template
            ></template
          >
          <template v-else
            ><button
              class="text-button"
              @click="processPurchaseRequest(request.id, 'withdraw')"
            >
              撤回申请
            </button>
            <details>
              <summary>持有人处理</summary>
              <button
                class="button secondary"
                @click="processPurchaseRequest(request.id, 'accept')"
              >
                持有人同意</button
              ><button
                class="text-button"
                @click="processPurchaseRequest(request.id, 'reject')"
              >
                持有人拒绝
              </button>
            </details></template
          >
        </div>
        <div v-if="request.status === 'accepted'" class="request-actions">
          <template v-if="request.incoming"
            ><p class="muted">等待买方确认。</p>
            <button class="button secondary" @click="confirming = request.id">
              买方付款
            </button></template
          >
          <template v-else
            ><button
              v-if="!account.member"
              class="button gold-button"
              @click="openDialog('membership')"
            >
              开通会员</button
            ><button
              v-else
              class="button primary"
              @click="confirming = request.id"
            >
              确认购买 · {{ request.amount }} 星币</button
            ><button
              class="text-button"
              @click="processPurchaseRequest(request.id, 'withdraw')"
            >
              取消购买
            </button></template
          >
        </div>
        <div
          v-if="confirming === request.id && request.status === 'accepted'"
          class="notice"
        >
          <p>
            {{
              request.incoming
                ? "买方付款成功，角色将转给对方，收入计入星币余额。"
                : "确认后扣除星币并获得角色，好感度保持 100%，双方私密记录不转移。"
            }}
          </p>
          <p v-if="!request.incoming">
            可交易星币 {{ account.coins - account.bonusCoins }} · 应付
            {{ request.amount }}
          </p>
          <button
            v-if="
              !request.incoming &&
              account.coins - account.bonusCoins < request.amount
            "
            class="button secondary"
            @click="openDialog('recharge')"
          >
            星币不足，去充值</button
          ><button v-else class="button primary" @click="pay(request.id)">
            确认付款</button
          ><button class="text-button" @click="confirming = null">
            暂不付款
          </button>
        </div>
        <RouterLink
          v-if="request.status === 'completed' && !request.incoming"
          to="/collection"
          class="text-button"
          >查看我的角色</RouterLink
        >
      </div>
    </article>
  </section>
</template>
<style scoped>
.purchase-requests {
  margin-top: 25px;
}
.request-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  margin-top: 12px;
}
.request-actions summary {
  cursor: pointer;
  color: var(--muted);
  font-size: 12px;
  margin-bottom: 8px;
}
.purchase-request-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  padding: 20px 0;
  border-bottom: 1px solid var(--border);
}
.purchase-request-row > div {
  min-width: 0;
}
.purchase-request-row p {
  overflow-wrap: anywhere;
  margin: 6px 0;
  font-size: 12px;
  color: var(--muted);
}
.purchase-request-row small {
  color: var(--gold);
}
.purchase-request-row button {
  flex-shrink: 0;
}
.tiny {
  margin-top: 12px;
}
</style>
