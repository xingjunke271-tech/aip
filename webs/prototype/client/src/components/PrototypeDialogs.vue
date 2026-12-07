<script setup lang="ts">
import characterOptions from "@aip/contracts/character-options.json";
import { formatProgress } from "../prototype/characterProgress";
import PurchaseRequests from "./PurchaseRequests.vue";
import { computed, nextTick, ref, watch } from "vue";
import { useRouter } from "vue-router";
import {
  account,
  platformBalance,
  acquireCharacter,
  buyGift,
  spendCoins,
  formatCoinSpend,
  canChat,
  canUseCharacterAction,
  characterCover,
  dialog,
  findCharacter,
  growProgress,
  giftCatalog,
  getMembershipBenefits,
  getMembershipPrice,
  refreshDailyEntitlements,
  memories,
  membershipPlans,
  membershipPeriods,
  messages,
  notify,
  orders,
  portrait,
  purchaseRequests,
  requestCharacterPurchase,
  type MembershipTier,
  type MembershipPeriod,
  type GiftId,
} from "../prototype/state";
import { loadChatPhoto, saveChatPhoto } from "../prototype/chatPhoto";
import UiIcon from "@client/components/UiIcon.vue";
import MembershipOptions from "./MembershipOptions.vue";
import ProgressStages from "@client/components/ProgressStages.vue";
import CharacterExtras from "./CharacterExtras.vue";
import {
  mediaTicketCosts,
  mediaTicketPrice,
} from "../prototype/mediaTicketConfig";
import { planCoinSpend, canWithdrawCoins } from "../prototype/coinWallet";
const messagePacks = [10, 50, 100];
const messagePack = ref(50);
const ticketPacks = [1, 10, 50];
const ticketPack = ref(10);
const shopGift = computed(() =>
  giftCatalog.find((gift) => gift.id === dialog.value?.giftId),
);
const shopPrice = computed(() =>
  dialog.value?.kind === "buy-gift"
    ? (shopGift.value?.price ?? 0)
    : dialog.value?.kind === "buy-tickets"
      ? ticketPack.value * mediaTicketPrice
      : messagePack.value,
);
const shopSpend = computed(() =>
  planCoinSpend(account, shopPrice.value, "platform"),
);
const giftSpend = computed(() =>
  planCoinSpend(account, selectedGift.value.price, "platform"),
);
const taskError = ref("");
const frozenPhotoTickets = ref(0);
const router = useRouter();
const element = ref<HTMLDialogElement | null>(null);
const character = computed(() =>
  findCharacter(dialog.value?.characterId ?? ""),
);
const amount = ref(100);
const mode = ref<"sale" | "share">("sale");
const busy = ref(false);
const feedback = ref("");
const purchaseNote = ref("");
const selectedGiftId = ref<GiftId>("rose");
const selectedGift = computed(
  () => giftCatalog.find((gift) => gift.id === selectedGiftId.value)!,
);
const giftPurchaseNote = ref("");
const giftBlockedReason = computed(() => {
  const c = character.value;
  const gift = selectedGift.value;
  if (!c || !canUseCharacterAction(c, "gift"))
    return "好感度达到 10 且具有互动资格后可送礼。";
  if (c.progress === 100) return "好感度已满，无需再使用好感道具。";
  if (c.giftCount >= 2) return "今天已向该角色送礼 2 次，明天再送吧。";
  if (c.progress + gift.growth > 100)
    return `距离完全攻略还差 ${100 - c.progress} 点，这件礼物无法完整生效。`;
  if (!account.gifts[gift.id] && platformBalance.value < gift.price)
    return "星币余额不足，暂时无法购买并送出。";
  return "";
});
const pendingPurchase = computed(() =>
  purchaseRequests.find(
    (request) =>
      request.characterId === character.value?.id &&
      ["pending", "accepted"].includes(request.status),
  ),
);
const membershipReturn = ref<{
  kind: "trade" | "list" | "purchase-request";
  characterId: string;
  amount: number;
  mode: "sale" | "share";
  note: string;
} | null>(null);
const title = computed(
  () =>
    ({
      detail: "这一刻，认识你",
      gift: "把心意送给 TA",
      "buy-gift": "确认购买礼物",
      "buy-messages": "再聊一会儿",
      "buy-tickets": "购买心动券",
      image: "留住这一刻",
      memory: "被认真记住的小事",
      progress: "好感度",
      voice: "语音消息",
      video: "让图片动起来",
      call: "语音通话",
      cover: "更换人物外观",
      advanced: "私密模式",
      "purchase-request": "申请购买私人角色",
      trade: "开启新的陪伴",
      list: "让心动，开始新的篇章",
      withdraw: "提现申请",
      membership: "让陪伴，多一点可能",
      recharge: "补充一点星光",
      feedback: "我们在认真听",
    })[dialog.value?.kind ?? "detail"],
);
watch(dialog, async (value) => {
  if (value) {
    taskError.value = "";
    amount.value = 100;
    messagePack.value = 50;
    ticketPack.value = 10;
    purchaseNote.value = "";
    selectedGiftId.value = "rose";
    giftPurchaseNote.value = "";
    mode.value = "sale";
    busy.value = false;
    await nextTick();
    if (!element.value?.open) element.value?.showModal();
  } else element.value?.close();
});
// 关闭原型弹窗，生成处理中保留当前任务。
function close() {
  if (!busy.value) {
    dialog.value = null;
    membershipReturn.value = null;
  }
}
// 开通会员前保留角色买卖步骤，开通后返回继续确认。
function openTradeMembership() {
  const current = dialog.value;
  if (
    !current?.characterId ||
    (current.kind !== "trade" &&
      current.kind !== "list" &&
      current.kind !== "purchase-request")
  )
    return;
  membershipReturn.value = {
    kind: current.kind,
    characterId: current.characterId,
    amount: amount.value,
    mode: mode.value,
    note: purchaseNote.value,
  };
  dialog.value = { kind: "membership" };
}
// 点击遮罩时关闭弹窗。
function onBackdrop(event: MouseEvent) {
  if (event.target === element.value) close();
}
// 从角色详情进入对应聊天。
function startChat() {
  if (!character.value || !canChat(character.value)) return;
  void router.push(`/chat/${character.value.id}`);
  dialog.value = null;
}
// 优先赠送库存礼物，无库存时购买并送出；先校验完整效果再扣资产。
function giveGift() {
  const c = character.value;
  const gift = selectedGift.value;
  if (!c || giftBlockedReason.value) return;
  if (!account.gifts[gift.id]) {
    if (!buyGift(gift.id)) return;
    const purchase = orders[0];
    if (purchase) {
      purchase.title = `购买并赠送 · ${gift.name}`;
      purchase.status = `已送给${c.name} · 1 件`;
    }
  }
  account.gifts[gift.id]--;
  growProgress(c, gift.growth, "gift");
  (messages[c.id] ?? (messages[c.id] = [])).push({
    id: Date.now(),
    role: "character",
    text: `收到你的${gift.name}啦。这一点小小的心意，我会认真珍藏。`,
  });
  dialog.value = null;
  notify(`心意已送达，${c.name}的好感度 +${gift.growth}`);
}
// 购买当前选中的礼物并在弹窗内显示到账反馈。
function buySelectedGift() {
  giftPurchaseNote.value = buyGift(selectedGiftId.value)
    ? `${selectedGift.value.name}已放入背包，可以继续赠送。`
    : "星币余额不足，可在个人中心充值星币。";
}
// 确认平台商品购买，重新校验余额后扣款并发放资产。
function confirmShopPurchase() {
  if (!shopSpend.value) return;
  if (dialog.value?.kind === "buy-tickets") {
    if (
      !ticketPacks.includes(ticketPack.value) ||
      !Number.isSafeInteger(account.mediaTickets + ticketPack.value)
    )
      return;
    const spent = spendCoins(ticketPack.value * mediaTicketPrice);
    if (!spent) return;
    account.mediaTickets += ticketPack.value;
    orders.unshift({
      id: Date.now(),
      title: `购买心动券 · ${ticketPack.value} 张`,
      amount: formatCoinSpend(spent),
      status: "已到账 · 永久有效",
    });
    notify(`已获得 ${ticketPack.value} 张心动券`);
    close();
    return;
  }
  if (dialog.value?.kind === "buy-gift") {
    if (shopGift.value && buyGift(shopGift.value.id)) close();
    return;
  }
  if (
    dialog.value?.kind !== "buy-messages" ||
    !messagePacks.includes(messagePack.value)
  )
    return;
  const count = messagePack.value * 2;
  if (!Number.isSafeInteger(account.purchased + count)) return;
  const spent = spendCoins(messagePack.value);
  if (!spent) return;
  account.purchased += count;
  orders.unshift({
    id: Date.now(),
    title: `购买聊天条数 · ${count} 条`,
    amount: formatCoinSpend(spent),
    status: "已到账 · 永久有效",
  });
  close();
  notify(`已获得 ${count} 条永久聊天额度`);
}
// 演示心动券冻结、成功保存或失败退回。
async function createPhoto() {
  const c = character.value;
  if (!c || c.online === false || !canUseCharacterAction(c, "image") || busy.value) return;
  const cost = mediaTicketCosts.image;
  if (account.mediaTickets < cost) {
    notify("心动券不足，可在背包购买，会员也可签到领取");
    return;
  }
  taskError.value = "";
  busy.value = true;
  frozenPhotoTickets.value = cost;
  account.mediaTickets -= cost;
  try {
    await new Promise((resolve) => setTimeout(resolve, 1600));
    const image = await loadChatPhoto(c.id);
    if (findCharacter(c.id)?.online === false || !canUseCharacterAction(c, "image")) throw new Error("unavailable");
    const list = messages[c.id] ?? (messages[c.id] = []);
    const createdAt = Date.now();
    const id = list.reduce((next, message) => Math.max(next, message.id + 1), createdAt);
    const message = { id, role: "character" as const, text: "想把这一刻分享给你。", createdAt };
    saveChatPhoto(c, message, image);
    list.push(message);
    if (dialog.value?.kind === "image" && dialog.value.characterId === c.id) dialog.value = null;
    notify("照片已放入聊天与心动相册");
  } catch {
    account.mediaTickets += cost;
    taskError.value = "拍照失败，心动券已退回，请重试。";
  } finally {
    busy.value = false;
    frozenPhotoTickets.value = 0;
  }
}
// 提交私人角色购买意向，提交成功后保留待处理记录。
function submitPurchaseRequest() {
  const c = character.value;
  if (c && requestCharacterPurchase(c, amount.value, purchaseNote.value))
    dialog.value = null;
}
// 确认原型市场交易并保留角色完全攻略状态。
function trade() {
  const c = character.value;
  if (c && acquireCharacter(c)) {
    dialog.value = null;
    void router.push(c.access === "shared" ? `/chat/${c.id}` : "/collection");
  }
}
// 校验 PLUS ×5 出售与共享资格并为私人角色创建示例挂牌。
function listCharacter() {
  const c = character.value;
  if (
    !c ||
    c.access !== "owned" ||
    (mode.value === "sale" && (!Number.isSafeInteger(amount.value) || amount.value <= 0))
  )
    return;
  if (account.member !== "plusx5") {
    openTradeMembership();
    return;
  }
  c.listing = mode.value;
  c.price = mode.value === "sale" ? amount.value : 0;
  dialog.value = null;
  notify(mode.value === "share" ? "已开启共享" : "已发布出售");
}
// 提交提现申请并冻结星币余额，不发起真实出款。
function withdraw() {
  if (account.member !== "plusx5") {
    notify("提现仅限 PLUS ×5 会员");
    return;
  }
  if (
    !Number.isSafeInteger(amount.value) ||
    amount.value <= 0 ||
    !canWithdrawCoins(account, amount.value, account.member)
  )
    return;
  account.coins -= amount.value;
  account.withdrawableCoins -= amount.value;
  account.frozenCoins += amount.value;
  orders.unshift({
    id: Date.now(),
    title: "提现申请",
    amount: `−${amount.value} 星币`,
    status: "待审核 · 手续费 5%",
    funding: `星币余额 −${amount.value} · 提现冻结 +${amount.value}`,
  });
  dialog.value = null;
  notify("提现申请已提交");
}
// 演示充值到账并记录测试订单。
function recharge(value: number) {
  if (
    !Number.isSafeInteger(value) ||
    value <= 0 ||
    !Number.isSafeInteger(account.coins + value)
  )
    return;
  account.coins += value;
  orders.unshift({
    id: Date.now(),
    title: "充值",
    amount: `+${value} 星币`,
    status: "已到账",
    funding: `星币 +${value}`,
  });
  dialog.value = null;
  notify("充值成功，已计入星币");
}
// 按发布配置记录套餐报价并补足当日权益，再返回待确认的角色买卖步骤。
async function subscribe(tier: MembershipTier, period: MembershipPeriod) {
  refreshDailyEntitlements();
  if (account.member === "plusx5" && tier === "plus") return;
  const plan = membershipPlans.find((item) => item.id === tier)!;
  const duration = membershipPeriods.find(
    (item) => item.name === period,
  )!.duration;
  const benefits = getMembershipBenefits(tier, period);
  const price = getMembershipPrice(tier, period);
  const upgrading = account.member === "plus" && tier === "plusx5";
  const addedQuota = Math.max(
    0,
    benefits.dailyQuota - account.memberQuotaGranted,
  );
  account.memberQuota += addedQuota;
  account.memberQuotaGranted += addedQuota;
  account.member = tier;
  account.memberPeriod = period;
  account.memberBenefits = benefits;
  orders.unshift({
    id: Date.now(),
    title: `会员 ${plan.name} · ${period}`,
    amount: upgrading ? `套餐价 ¥${price}` : `¥${price}`,
    status: `已生效 · ${duration} · 今日聊天额度 +${addedQuota} 条 · 心动券需签到领取`,
  });
  const pending = membershipReturn.value;
  membershipReturn.value = null;
  dialog.value = pending
    ? { kind: pending.kind, characterId: pending.characterId }
    : null;
  if (pending) {
    await nextTick();
    amount.value = pending.amount;
    mode.value = pending.mode;
    purchaseNote.value = pending.note;
  }
  notify(
    `${plan.name} ${period}已生效${addedQuota ? "，今日聊天额度已到账" : "，今日额度不重复发放"}`,
  );
}
</script>
<template>
  <dialog
    ref="element"
    class="prototype-dialog"
    :class="{
      'detail-dialog': dialog?.kind === 'detail',
      'membership-dialog': dialog?.kind === 'membership',
      'gift-dialog': dialog?.kind === 'gift',
      'affinity-dialog': dialog?.kind === 'progress',
    }"
    aria-labelledby="dialog-title"
    @cancel.prevent="close"
    @click="onBackdrop"
  >
    <template v-if="dialog"
      ><button
        class="dialog-close icon-button"
        aria-label="关闭弹窗"
        :disabled="busy"
        @click="close"
      >
        <UiIcon name="close" />
      </button>
      <template v-if="dialog.kind === 'detail' && character"
        ><img
          class="detail-art"
          :src="characterCover(character.id)"
          :alt="character.name"
        />
        <div class="detail-content">
          <span class="eyebrow">{{ character.english }} · AI CHARACTER</span>
          <h2 id="dialog-title">
            {{ character.name }} <small>{{ character.age }} 岁</small>
          </h2>
          <p class="muted">{{ character.occupation }}</p><p v-if="character.countryRegion" class="character-background-info"><span v-if="character.countryRegion">{{characterOptions.countryRegions.find(item => item.value === character?.countryRegion)?.label}}</span></p>
          <blockquote>“{{ character.quote }}”</blockquote>
          <p class="detail-description">{{ character.description }}</p>
          <div class="row-between">
            <span>好感度</span
            ><strong class="purple">{{ formatProgress(character.progress) }}%</strong>
          </div>
          <div class="progress-track">
            <i :style="{ width: character.progress + '%' }" />
          </div>
          <p class="tiny muted">
            {{
              character.progress === 100
                ? "完全攻略 · 买入或共享后仍为 100"
                : "完全攻略后成为私人伴侣，其他用户将停止互动。"
            }}
          </p>
          <button
            class="text-button"
            @click="dialog = { kind: 'progress', characterId: character.id }"
          >
            查看五阶段解锁规则
          </button>
          <button
            v-if="canChat(character)"
            class="button primary full-width"
            @click="startChat"
          >
            {{ character.progress === 100 ? "继续专属陪伴" : "和 TA 聊聊" }}
            <UiIcon name="chat" :size="17" /></button
          ><button
            v-else-if="character.listing && character.access === 'locked'"
            class="button primary full-width"
            @click="dialog = { kind: 'trade', characterId: character.id }"
          >
            {{ character.listing === "sale" ? "购买私人角色" : "与共享角色聊天" }}
            <UiIcon name="arrow" :size="17" />
          </button>
          <p v-else class="notice">
            {{
              character.access === "locked"
                ? "该角色已由他人私人持有，暂不可互动。"
                : "该角色挂牌中，撤回后可继续互动。"
            }}
          </p>
          <button
            v-if="character.access === 'locked' && character.progress === 100"
            class="button secondary full-width"
            @click="
              dialog = { kind: 'purchase-request', characterId: character.id }
            "
          >
            申请购买角色
          </button>
        </div></template
      >
      <div v-else class="dialog-body">
        <span v-if="dialog.kind !== 'progress'" class="dialog-eyebrow"
          ><UiIcon name="spark" :size="16" /> A LITTLE MOMENT FOR YOU</span
        >
        <h2 id="dialog-title">{{ title }}</h2>
        <template
          v-if="
            dialog.kind === 'buy-gift' ||
            dialog.kind === 'buy-messages' ||
            dialog.kind === 'buy-tickets'
          "
        >
          <template v-if="dialog.kind === 'buy-gift'">
            <h3>{{ shopGift?.name }} ×1</h3>
            <p class="muted">{{ shopGift?.description }}</p>
            <p class="notice">购买后放入背包，可选择角色赠送。</p>
          </template>
          <template v-else-if="dialog.kind === 'buy-tickets'">
            <p class="muted">{{ mediaTicketPrice }} 星币 / 张，永久有效。</p>
            <label class="form-label"
              >选择心动券数量
              <select v-model.number="ticketPack">
                <option
                  v-for="count in ticketPacks"
                  :key="count"
                  :value="count"
                >
                  {{ count }} 张 · {{ count * mediaTicketPrice }} 星币
                </option>
              </select>
            </label>
            <p class="notice">
              到账 {{ ticketPack }} 张心动券，可用于已解锁的影像与语音互动。
            </p>
          </template>
          <template v-else>
            <p class="muted">1 星币兑换 2 条聊天额度，永久有效。</p>
            <label class="form-label"
              >选择聊天额度包
              <select v-model.number="messagePack">
                <option
                  v-for="price in messagePacks"
                  :key="price"
                  :value="price"
                >
                  {{ price }} 星币 · {{ price * 2 }} 条
                </option>
              </select>
            </label>
            <p class="notice">到账 {{ messagePack * 2 }} 条永久额度。</p>
          </template>
          <p class="notice">
            商品价格：<strong>{{ shopPrice }} 星币</strong>
          </p>
          <p class="muted">可用星币 {{ account.coins }}</p>
          <p class="notice" v-if="shopSpend">
            本次扣除：{{ formatCoinSpend(shopSpend) }}
          </p>
          <p class="notice" v-else>星币余额不足，请先充值。</p>
          <p class="tiny muted">优先使用赠送与普通余额，最后使用卖出收入。</p>
          <div class="gift-dialog-actions">
            <button class="button secondary" @click="close">取消</button>
            <button
              class="button primary"
              :disabled="!shopSpend"
              @click="confirmShopPurchase"
            >
              确认购买 · {{ shopPrice }} 星币
            </button>
          </div>
        </template>
        <template v-else-if="dialog.kind === 'gift' && character"
          ><p class="muted">送给 {{ character.name }}，让心动再靠近一点。</p>
          <div class="gift-selector" role="group" aria-label="选择礼物">
            <button
              v-for="gift in giftCatalog"
              :key="gift.id"
              :class="{ selected: selectedGiftId === gift.id }"
              :aria-pressed="selectedGiftId === gift.id"
              @click="
                selectedGiftId = gift.id;
                giftPurchaseNote = '';
              "
            >
              <span class="gift-stock">× {{ account.gifts[gift.id] }}</span
              ><span
                class="gift-symbol"
                :style="{ '--gift-color': gift.color }"
                >{{ gift.symbol }}</span
              ><strong>{{ gift.name }}</strong
              ><small>好感度 +{{ gift.growth }}</small>
            </button>
          </div>
          <div class="selected-gift-summary">
            <div>
              <h3>{{ selectedGift.name }}</h3>
              <p>{{ selectedGift.description }}</p>
            </div>
            <strong>+{{ selectedGift.growth }}<small>好感度</small></strong>
          </div>
          <div class="notice">
            今日送礼 {{ character.giftCount }} / 2 次 · 当前好感度
            {{ formatProgress(character.progress) }}%
          </div>
          <p class="tiny muted">
            可用星币 {{ account.coins }}，优先使用不可提现额度。
          </p>
          <p v-if="giftBlockedReason" class="gift-limit-note">
            {{ giftBlockedReason }}
          </p>
          <p v-if="giftSpend" class="tiny muted">
            购买 1 件价格 {{ selectedGift.price }} 星币 · 实际扣除：{{
              formatCoinSpend(giftSpend)
            }}；赠送已有库存不扣币。
          </p>
          <div class="gift-dialog-actions">
            <button
              class="button primary"
              :disabled="!!giftBlockedReason"
              @click="giveGift"
            >
              {{
                account.gifts[selectedGift.id]
                  ? `送出${selectedGift.name}`
                  : `购买并送出 · ${selectedGift.price} 星币`
              }}
              <UiIcon name="gift" :size="17" />
            </button>
            <button class="button secondary" @click="buySelectedGift">
              仅购买 1 件 · {{ selectedGift.price }} 星币
            </button>
          </div>
          <p v-if="giftPurchaseNote" class="notice" role="status">
            {{ giftPurchaseNote }}
          </p>
          <p class="tiny muted">
            好感度 10
            解锁赠礼。无法完整生效时不会消耗礼物。
          </p></template
        >
        <ProgressStages
          v-else-if="dialog.kind === 'progress' && character"
          :current="character.progress"
          :highest="character.maxProgress ?? character.progress"
          :can-interact="canChat(character)"
        />
        <CharacterExtras
          v-else-if="
            character &&
            (dialog.kind === 'voice' ||
              dialog.kind === 'video' ||
              dialog.kind === 'call' ||
              dialog.kind === 'cover' ||
              dialog.kind === 'advanced')
          "
          :character="character"
          :kind="dialog.kind"
          @close="close"
        />
        <template v-else-if="dialog.kind === 'purchase-request' && character">
          <p class="muted">{{ character.name }} · 私人角色 · 好感度 100</p>
          <p v-if="character.access !== 'locked'" class="notice">
            当前角色无需申请购买。
          </p>
          <PurchaseRequests
            v-else-if="pendingPurchase"
            :character-id="character.id"
          />
          <template v-else>
            <label class="form-label"
              >意向出价（星币）<input
                v-model.number="amount"
                type="number"
                min="1"
                step="1"
            /></label>
            <label class="form-label"
              >给持有人的备注<textarea
                v-model="purchaseNote"
                maxlength="200"
                rows="3"
                placeholder="说明你的购买意向（选填）"
              />
            </label>
            <p class="notice">
              提交申请不扣除星币。持有人同意后，由你确认付款，成交后获得角色互动资格。
            </p>
            <button
              v-if="!account.member"
              class="button gold-button full-width"
              @click="openTradeMembership"
            >
              开通会员后申请购买
            </button>
            <button
              v-else
              class="button primary full-width"
              :disabled="mode === 'sale' && (!Number.isSafeInteger(amount) || amount <= 0)"
              @click="submitPurchaseRequest"
            >
              提交购买申请
            </button>
          </template>
        </template>
        <template v-else-if="dialog.kind === 'image' && character"
          ><p class="muted">留一张 {{ character.name }} 的日常照片。</p>
          <div class="notice">
            每张图片消耗心动券 ×{{
              busy ? frozenPhotoTickets : mediaTicketCosts.image
            }}
            · 当前可用
            {{ account.mediaTickets }}
            张
          </div>
          <button
            class="button primary full-width"
            :disabled="busy || account.mediaTickets < mediaTicketCosts.image"
            @click="createPhoto"
          >
            {{
              busy
                ? "正在拍照…"
                : "拍一张"
            }}<UiIcon name="image" :size="17" />
          </button>
          <p v-if="taskError" class="notice" role="alert">{{ taskError }}</p>
          <p
            v-if="!busy && account.mediaTickets < mediaTicketCosts.image"
            class="notice"
          >
            心动券不足。
            <button
              class="text-button"
              @click="dialog = { kind: 'buy-tickets' }"
            >
              购买心动券
            </button>
          </p>
          <p class="tiny muted">
            照片将保存到聊天和相册。
          </p></template
        >
        <template v-else-if="dialog.kind === 'memory' && character"
          ><p class="muted">
            {{ character.name }} 记住的关于你的小事，仅你可见。
          </p>
          <div
            v-for="(memory, index) in memories[character.id] ?? []"
            :key="index"
            class="memory-item"
          >
            <UiIcon name="book" :size="17" />
            <span>{{ memory }}</span>
            <button
              type="button"
              class="ui-button ui-button-icon"
              style="margin-inline-start: auto; flex-shrink: 0"
              aria-label="删除"
              title="删除"
              @click="
                memories[character.id]?.splice(index, 1);
                notify('已删除记忆');
              "
            >
              <UiIcon name="trash" :size="17" />
            </button>
          </div>
          <div
            v-if="!memories[character.id]?.length"
            class="empty-state compact"
          >
            <UiIcon name="book" :size="28" />
            <p>还没有记忆，留一点时间慢慢了解。</p>
          </div>
          <p class="notice">交易与共享不会转移其他用户的私密记忆。</p></template
        >
        <template v-else-if="dialog.kind === 'trade' && character"
          ><div class="trade-person">
            <img :src="portrait(character.id)" :alt="character.name" />
            <div>
              <h3>{{ character.name }}</h3>
              <span class="pill gold">好感度 100 · 全部角色功能已解锁</span>
            </div>
          </div>
          <dl class="summary-list">
            <div>
              <dt>获得方式</dt>
              <dd>
                {{
                  character.listing === "sale"
                    ? "购买 · 私人持有"
                    : "共享互动"
                }}
              </dd>
            </div>
            <div v-if="character.listing === 'sale'">
              <dt>所需星币</dt>
              <dd>{{ character.price }} 星币</dd>
            </div>
            <div v-if="character.listing === 'sale'">
              <dt>可用星币</dt>
              <dd>{{ account.coins - account.bonusCoins }} 星币</dd>
            </div>
            <div v-if="character.listing === 'sale'">
              <dt>星币</dt>
              <dd>{{ account.bonusCoins }} 星币 · 不用于角色交易</dd>
            </div>
          </dl>
          <p class="notice">
            无需重新攻略，不包含他人的聊天和记忆。聊天与图片使用你自己的额度和道具。
          </p>
          <p v-if="character.listing === 'sale'" class="tiny muted">
            购买角色需 PLUS 或 PLUS ×5，出售和共享角色需 PLUS ×5。
          </p>
          <button
            v-if="!account.member"
            class="button gold-button full-width"
            @click="openTradeMembership"
          >
            <UiIcon name="crown" :size="17" /> 开通会员后继续
          </button>
          <button
            v-else
            class="button primary full-width"
            :disabled="
              character.access === 'owned' ||
              (character.listing === 'sale' && account.coins - account.bonusCoins < character.price)
            "
            @click="trade"
          >
            {{
              character.listing === "sale" && account.coins - account.bonusCoins < character.price
                ? "星币不足，请先充值"
                : character.listing === "sale"
                  ? "确认购买"
                  : "和 TA 聊聊"
            }}
          </button>
          </template
        >
        <template v-else-if="dialog.kind === 'list' && character"
          ><p class="muted">{{ character.name }} · 好感度 100 永久保留</p>
          <div class="segmented">
            <button :class="{ active: mode === 'sale' }" @click="mode = 'sale'">
              出售角色 · PLUS ×5</button
            ><button
              :class="{ active: mode === 'share' }"
              @click="mode = 'share'"
            >
              共享角色 · PLUS ×5
            </button>
          </div>

          <label v-if="mode === 'sale'" class="form-label"
            >出售价格（星币）<input
              v-model.number="amount"
              type="number"
              min="1"
              step="1"
          /></label>
          <p class="notice">
            {{ mode === "share" ? "共享后仍可陪伴。其他用户实际消耗心动券价值的 5%，计入你的可提现星币；购买和赠送券均计入。" : "出售挂牌后暂停互动，可随时撤回。" }} 私密聊天、记忆与相册不会转交。
          </p>
          <p class="tiny muted">
            出售和共享角色需处于 PLUS ×5 有效期内，开通后可继续设置挂牌。
          </p>
          <button
            v-if="account.member !== 'plusx5'"
            class="button gold-button full-width"
            @click="openTradeMembership"
          >
            <UiIcon name="crown" :size="17" />
            {{ account.member ? "升级 PLUS ×5 后挂牌" : "开通 PLUS ×5 后挂牌" }}
          </button>
          <button
            v-else
            class="button primary full-width"
            :disabled="!Number.isSafeInteger(amount) || amount <= 0"
            @click="listCharacter"
          >
            {{ mode === "share" ? "开启共享" : "确认出售" }}
          </button></template
        >
        <template v-else-if="dialog.kind === 'withdraw'">
          <div v-if="account.member !== 'plusx5'" class="withdraw-gate">
            <UiIcon name="crown" :size="36" /><span class="eyebrow gold-text"
              >PLUS ×5 专属权益</span
            >
            <h3>让心动收获，自由支配</h3>
            <p>
              开通 PLUS ×5
              后，可申请提取卖出角色所得与共享分红星币；充值、赠送不可直接提现。
            </p>
            <strong
              >{{ account.coins.toLocaleString() }} <small>星币</small></strong
            ><button
              class="button gold-button full-width"
              @click="dialog = { kind: 'membership' }"
            >
              查看 PLUS ×5 权益</button
            ><span class="muted tiny">普通用户与 PLUS 暂不支持提现</span>
          </div>
          <template v-else
            ><p class="muted">
              可提现 {{ account.withdrawableCoins }} 星币 · 冻结中
              {{ account.frozenCoins }} 星币
            </p>
            <label class="form-label"
              >申请金额（星币）<input
                v-model.number="amount"
                type="number"
                min="1"
                :max="account.withdrawableCoins"
                step="1"
            /></label>
            <dl class="summary-list">
              <div>
                <dt>手续费</dt>
                <dd>5%</dd>
              </div>
              <div>
                <dt>扣费后金额</dt>
                <dd>
                  {{
                    Number.isFinite(amount) && amount > 0
                      ? (amount * 0.95).toFixed(2)
                      : "0.00"
                  }}
                  星币等值
                </dd>
              </div>
            </dl>
            <p class="notice">
              PLUS ×5
              会员仅可提取卖出角色所得与共享分红星币。充值、赠送不可直接提现。提交后冻结申请金额，不能重复使用。审核通过后安排打款，失败不收手续费。
            </p>
            <button
              class="button primary full-width"
              :disabled="
                !Number.isSafeInteger(amount) ||
                amount <= 0 ||
                !canWithdrawCoins(account, amount, account.member)
              "
              @click="withdraw"
            >
              提交提现申请
            </button></template
          ></template
        >
        <MembershipOptions
          v-else-if="dialog.kind === 'membership'"
          @subscribe="subscribe"
          @view-check-in="
            close();
            router.push('/check-in');
          "
        />
        <template v-else-if="dialog.kind === 'recharge'"
          ><p class="muted">星币余额 {{ account.coins }}</p>
          <div class="plan-grid">
            <button
              v-for="value in [500, 2000]"
              :key="value"
              @click="recharge(value)"
            >
              <UiIcon name="diamond" :size="28" /><strong
                >{{ value }} 星币</strong
              ><small>充值 <UiIcon name="arrow" :size="14" /></small>
            </button>
          </div>
          <p class="notice">
            充值获得星币，可用于消费和角色交易，不增加可提现额度。赠送星币仅限平台商品。
          </p></template
        >
        <template v-else-if="dialog.kind === 'feedback'"
          ><p class="muted">哪里让你心动，哪里还可以更好？</p>
          <label class="form-label"
            >你的建议<textarea
              v-model="feedback"
              rows="5"
              maxlength="500"
              placeholder="分享你的体验…"
            /></label
          ><button
            class="button primary full-width"
            :disabled="!feedback.trim()"
            @click="
              notify('反馈已提交');
              feedback = '';
              dialog = null;
            "
          >
            提交反馈
          </button></template
        >
      </div>
    </template>
  </dialog>
</template>
