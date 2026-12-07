<script setup lang="ts">
import { clientLanguage } from '../locales/client-language';
import { clientText as ct } from '../locales/client';

import { computed, ref } from 'vue';
import type { ClientAffinity, ClientAssetOperation, ClientChatMessage, ClientGift } from '@aip/contracts';
import { clientErrorCode, newClientRequestId, submitClientAssetOperation } from '../api/client-api';
import { accountOverview, accountOverviewError as error, accountOverviewLoading as loading, refreshClientOverview as load, updateClientOverview } from '../state/client-account-state';
import { showClientToast } from '../state/client-toast';
import ClientButton from './ClientButton.vue';
import ClientDialog from './ClientDialog.vue';
import ClientPopover from './ClientPopover.vue';
import ClientPurchaseChoices from './ClientPurchaseChoices.vue';
import ClientQuantityStepper from './ClientQuantityStepper.vue';
import RuleHint from './RuleHint.vue';
import UiIcon from './UiIcon.vue';

const props=defineProps<{characterId?:string; affinity?:ClientAffinity; canSend?:boolean; hideGifts?:boolean; privateMode?:boolean}>();
const emit=defineEmits<{ sent:[affinity:ClientAffinity,message?:ClientChatMessage,effect?:{icon:string;origin?:{x:number;y:number}}]; recharge:[] }>();
const assets=computed(()=>accountOverview.value?.assets);
const quota=computed(()=>accountOverview.value?.quota);
const selectedGiftId=ref('');
const selectedGift=computed(()=>assets.value?.gifts.find(gift=>gift.id===selectedGiftId.value) ?? assets.value?.gifts[0]);
const confirmOpen=ref(false);
const giftAnchor=ref<HTMLElement>();
const giftOperation=ref<ClientAssetOperation>();
const purchase=ref<'tickets'|'chat'>();
const quantity=ref('');
const label=ref('');
const busy=defineModel<boolean>('busy',{default:false});
const unconfirmed=new Map<string,string>();
const chatPacks=[10,50,100] as const;
const ticketPacks=[1,10,20,50];
const daily=computed(()=>quota.value ? quota.value.daily+quota.value.checkIn : undefined);
const purchaseOptions=computed(() => purchase.value==='chat'
  ? chatPacks.map(stars=>({id:String(stars),title:ct('{0} 条',stars*2),detail:ct('{0} 星币',stars)}))
  : ticketPacks.map(amount=>({id:String(amount),title:ct('{0} 张',amount),detail:ct('{0} 星币',amount*(assets.value?.ticketPrice??0))})));
const operation=computed<ClientAssetOperation|undefined>(()=>{
  const amount=Number(quantity.value);
  if (purchase.value==='chat') {
    const stars=chatPacks.find(pack=>pack===amount);
    return stars ? {kind:'buy-chat',stars} : undefined;
  }
  if (purchase.value==='tickets') {
    const price=assets.value?.ticketPrice;
    return price && ticketPacks.includes(amount) ? {kind:'buy-ticket',quantity:amount,price} : undefined;
  }
  return giftOperation.value;
});
const rejectedBalance=ref(false);
const cost=computed(()=>{
  const action=operation.value;
  if (action?.kind==='buy-chat') return action.stars;
  return action && 'price' in action ? action.price*('quantity' in action?action.quantity:1) : 0;
});
const giftBlockReason=computed(()=>{
  if (!props.canSend || props.affinity?.privateRole) return ct('当前角色暂无法收礼。');
  if ((props.affinity?.highest??0)<10) return ct('好感度达到 10% 后可送礼。');
  return '';
});
const canGift=computed(()=>!!props.characterId && !giftBlockReason.value);
const giftExceedsAffinityCap=computed(()=>canGift.value && (props.affinity?.current??0)+(selectedGift.value?.growth??0)>100);
const canConfirm=computed(()=>!!operation.value && !rejectedBalance.value && cost.value<=(assets.value?.stars??0)
  && (!(operation.value.kind==='send' || operation.value.kind==='buy-send') || canGift.value));
const giftedCost=computed(()=>Math.min(cost.value,assets.value?.gifted??0));
const paidCost=computed(()=>Math.min(cost.value-giftedCost.value,assets.value?.paid??0));
const withdrawableCost=computed(()=>Math.min(cost.value-giftedCost.value-paidCost.value,assets.value?.withdrawable??0));

// 打开礼物确认气泡或钱包确认弹窗，并保存待处理的操作。
function select(action:ClientAssetOperation,title:string,anchor?:EventTarget|null) {
  if (busy.value) return;
  if (anchor instanceof HTMLElement) {
    if (confirmOpen.value && giftAnchor.value===anchor) { confirmOpen.value=false; return; }
    giftAnchor.value=anchor;
  }
  rejectedBalance.value=false;
  purchase.value=undefined;
  giftOperation.value=action;
  label.value=title;
  confirmOpen.value=true;
}

// 在资产卡片打开购买弹窗并显示可选数量。
function openPurchase(kind: 'tickets'|'chat') {
  rejectedBalance.value=false;
  purchase.value=kind;
  quantity.value=purchaseOptions.value[0]?.id??'';
  label.value=kind==='chat'?ct('购买聊天额度'):ct('购买心动券');
  confirmOpen.value=true;
}

// 等购买弹窗退场后再打开充值弹窗。
const rechargeAfterClose=ref(false);
function switchToRecharge() {
  rechargeAfterClose.value=true;
  confirmOpen.value=false;
}
function afterClose() {
  if (!rechargeAfterClose.value) return;
  rechargeAfterClose.value=false;
  emit('recharge');
}

// 按已确认的库存状态选择送出或购买并送出。
function selectGift(gift:ClientGift,event:MouseEvent) {
  if (!props.characterId || !canGift.value) return;
  if (gift.quantity) select({kind:'send',giftId:gift.id,characterId:props.characterId},ct('送出「{0}」',ct(gift.name)),event.currentTarget);
  else select({kind:'buy-send',giftId:gift.id,characterId:props.characterId,price:gift.price},ct('购买并送出「{0}」',ct(gift.name)),event.currentTarget);
}

// 确认后写入服务端，网络中断时重试同一操作编号。
async function confirm() {
  const action=operation.value;
  if (!action || busy.value || !canConfirm.value) return;
  const key=JSON.stringify(action);
  const id=unconfirmed.get(key)??newClientRequestId();
  unconfirmed.set(key,id);
  const gift='giftId' in action?assets.value?.gifts.find(item=>item.id===action.giftId):undefined;
  const rect=giftAnchor.value?.getBoundingClientRect();
  const effect=gift?{icon:gift.icon,origin:rect?{x:rect.left+rect.width/2,y:rect.top+rect.height/2}:undefined}:undefined;
  busy.value=true;
  try {
    const {data}=await updateClientOverview(()=>submitClientAssetOperation(id,action,props.privateMode));
    unconfirmed.delete(key);
    if (data.affinity) emit('sent',data.affinity,data.message,effect);
    if (action.kind!=='send' && action.kind!=='buy-send') showClientToast(ct('购买成功'),'success');
    confirmOpen.value=false;
  } catch (failure) {
    showClientToast(failure instanceof Error?failure.message:ct('操作失败，请稍后重试。'),'error');
    const code=clientErrorCode(failure);
    if (code==='balanceLow') {
      rejectedBalance.value=true;
      await load();
      if (!error.value) rejectedBalance.value=false;
    } else if (code==='priceChanged' || code==='stockChanged' || code==='giftUnavailable') {
      confirmOpen.value=false;
      await load();
    } else if (code==='requestConflict') {
      unconfirmed.delete(key);
      confirmOpen.value=false;
    }
  } finally { busy.value=false; }
}
</script>

<template>
  <section class="assets-panel" :class="{'account-assets':!characterId}">
    <p v-if="loading && !assets" class="client-muted" role="status">{{ ct('正在加载资产…') }}</p>
    <div v-if="error" role="alert" class="client-error">{{ error }} <ClientButton variant="text" @click="load">{{ ct('重试') }}</ClientButton></div>
    <div v-if="assets && !characterId" class="wallet-balances" :aria-label="ct('钱包')">
      <article class="wallet-card wallet-primary">
        <div class="wallet-title"><UiIcon name="diamond" :size="17" /> {{ ct('星币') }} <RuleHint :label="ct('星币')">{{ ct('可用于购买平台商品。赠送星币限平台商品消费。') }}</RuleHint></div>
        <strong>{{ assets.stars.toLocaleString(clientLanguage) }} <small>{{ ct('星币') }}</small></strong>
        <ClientButton variant="text" size="small" @click="emit('recharge')">{{ ct('充值') }} <UiIcon name="arrow" :size="15" /></ClientButton>
      </article>
      <article class="wallet-card">
        <div class="wallet-title"><UiIcon name="coin" :size="17" /> {{ ct('可提现星币') }} <RuleHint :label="ct('可提现星币')">{{ ct('角色出售收入计入可提现余额。') }}</RuleHint></div>
        <strong>{{ assets.withdrawable.toLocaleString(clientLanguage) }} <small>{{ ct('星币') }}</small></strong>
      </article>
      <article class="wallet-card">
        <div class="wallet-title"><UiIcon name="spark" :size="17" /> {{ ct('心动券') }} <RuleHint :label="ct('心动券')">{{ ct('心动券永久有效，可用于解锁支持的媒体互动。') }}</RuleHint></div>
        <strong>{{ assets.tickets.toLocaleString(clientLanguage) }} <small>{{ ct('张') }}</small></strong>
        <ClientButton v-if="assets.ticketPrice!==null" variant="text" size="small" @click="openPurchase('tickets')">{{ ct('购买心动券') }} <UiIcon name="arrow" :size="15" /></ClientButton>
      </article>
      <article class="wallet-card">
        <div class="wallet-title"><UiIcon name="chat" :size="17" /> {{ ct('聊天额度') }}
          <RuleHint :label="ct('聊天额度')">
            <p v-if="quota">{{ ct('每日') }} {{ daily }} {{ ct('条 · 永久') }} {{ quota.permanent }} {{ ct('条') }}</p>
            <p>{{ ct('先使用每日额度，再使用永久额度。每日额度按账号时区刷新。') }}</p>
          </RuleHint>
        </div>
        <strong>{{ quota && daily!==undefined ? (daily+quota.permanent).toLocaleString(clientLanguage) : '—' }} <small>{{ ct('条') }}</small></strong>
        <ClientButton variant="text" size="small" @click="openPurchase('chat')">{{ ct('购买聊天额度') }} <UiIcon name="arrow" :size="15" /></ClientButton>
      </article>
    </div>
    <slot name="after-wallet" />
    <template v-if="characterId && assets && selectedGift">
      <div class="gift-picker" role="group" :aria-label="ct('选择礼物')">
        <button v-for="gift in assets.gifts" :key="gift.id" type="button" class="gift-choice"
          :aria-pressed="selectedGift.id===gift.id" :disabled="busy" @click="selectedGiftId=gift.id; confirmOpen=false">
          <span class="asset-stock gift-stock">× {{ gift.quantity }}</span>
          <span class="gift-symbol" aria-hidden="true">{{ gift.icon }}</span>
          <strong>{{ ct(gift.name) }}</strong>
          <small>{{ ct('好感度 +') }}{{ gift.growth }}</small>
        </button>
      </div>
      <div class="gift-selection">
        <div>
          <strong>{{ ct(selectedGift.name) }}</strong>
          <span class="gift-price">{{ selectedGift.price }} {{ ct('星币 / 件') }}</span>
        </div>
        <strong class="gift-growth">+{{ selectedGift.growth }}<small>{{ ct('好感度') }}</small></strong>
      </div>
      <div class="gift-balances">
        <span>{{ ct('可用星币') }} <strong>{{ assets.stars.toLocaleString(clientLanguage) }}</strong></span>
        <span v-if="affinity">{{ ct('当前好感度') }} <strong>{{ affinity.current.toFixed(1) }}%</strong></span>
      </div>
      <p class="gift-rule">
        {{ giftBlockReason || (giftExceedsAffinityCap ? ct('每天最多向同一角色送礼 2 次，好感度最多加到 100%。') : ct('每天最多向同一角色送礼 2 次。')) }}
      </p>
      <div class="gift-actions">
        <ClientButton variant="primary" aria-haspopup="dialog" :aria-expanded="confirmOpen && operation?.kind!=='buy'"
          :disabled="!canGift || busy" @click="selectGift(selectedGift,$event)">
          <UiIcon name="gift" :size="17" /> {{ selectedGift.quantity ? ct('送出礼物') : ct('购买并送出') }}
        </ClientButton>
        <ClientButton aria-haspopup="dialog" :aria-expanded="confirmOpen && operation?.kind==='buy'" :disabled="busy"
          @click="select({kind:'buy',giftId:selectedGift.id,quantity:1,price:selectedGift.price},ct('购买「{0}」',ct(selectedGift.name)),$event.currentTarget)">
          {{ ct('仅购买') }}
        </ClientButton>
      </div>
    </template>
    <template v-else-if="assets && !hideGifts">
      <div class="asset-gifts">
        <article v-for="gift in assets.gifts" :key="gift.id" class="asset-gift">
          <span class="asset-icon" aria-hidden="true">{{ gift.icon }}</span>
          <div><strong>{{ ct(gift.name) }}</strong> <span class="asset-stock">× {{ gift.quantity }}</span>
            <small>{{ ct('好感度 +') }}{{ gift.growth }} · {{ gift.price }} {{ ct('星币 / 件') }}</small>
          </div>
          <div class="assets-actions">
            <ClientButton variant="text" size="small" @click="select({kind:'buy',giftId:gift.id,quantity:1,price:gift.price},ct('购买「{0}」',ct(gift.name)))">
              {{ ct('购买 1 件') }}
            </ClientButton>
          </div>
        </article>
      </div>
      <p v-if="!assets.gifts.length" class="client-muted">{{ ct('暂无礼物。') }}</p>
    </template>
    <component :is="characterId ? ClientPopover : ClientDialog" v-model="confirmOpen" :title="label" :busy="busy"
      v-bind="characterId ? { anchor: giftAnchor } : { onClosed: afterClose }">
      <template #title-actions>
        <ClientQuantityStepper v-if="characterId && giftOperation?.kind==='buy'" v-model="giftOperation.quantity" :max="100" :disabled="busy" />
      </template>
      <div class="asset-confirm" :class="{ 'gift-confirm': characterId }">
        <ClientPurchaseChoices v-if="purchase" v-model="quantity" :label="label" :options="purchaseOptions" :disabled="busy" />
        <div v-if="cost" class="asset-total"><span>{{ ct('合计') }}</span><strong>{{ cost.toLocaleString(clientLanguage) }} {{ ct('星币') }}</strong></div>
        <p v-if="cost" class="client-muted">{{ ct('可用') }} {{ assets?.stars??0 }} {{ ct('星币 · 赠送') }} {{ giftedCost }} {{ ct('· 普通') }} {{ paidCost }} {{ ct('· 可提现') }} {{ withdrawableCost }}</p>
        <template v-if="rejectedBalance || cost>(assets?.stars??0)">
          <RouterLink v-if="characterId" :to="{name:'account',query:{buy:'recharge'}}" class="ui-button ui-button-text" @click="confirmOpen=false">{{ ct('星币不足，去充值 →') }}</RouterLink>
          <ClientButton v-else variant="text" @click="switchToRecharge">{{ ct('星币不足，去充值') }} <UiIcon name="arrow" :size="15" /></ClientButton>
        </template>
        <p v-if="operation?.kind==='send'">{{ ct('使用背包里的 1 件礼物。') }}</p>
        <div class="asset-confirm-actions">
          <ClientButton v-if="characterId" size="small" :disabled="busy" @click="confirmOpen=false">{{ ct('取消') }}</ClientButton>
          <ClientButton variant="primary" :size="characterId ? 'small' : 'medium'" block :loading="busy" :disabled="!canConfirm" @click="confirm">
            {{ operation?.kind==='send'?ct('确认送出'):operation?.kind==='buy-send'?ct('确认购买并送出'):ct('确认购买') }}
          </ClientButton>
        </div>
      </div>
    </component>
  </section>
</template>

<style scoped>
.assets-panel,.asset-confirm { display:grid; gap:12px; min-width:0; }
.account-assets { gap:20px; }
.assets-actions { display:flex; flex-wrap:wrap; gap:8px 14px; align-items:center; }
.gift-picker { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; }
.gift-choice { position:relative; display:grid; justify-items:center; gap:4px; min-width:0; padding:15px 6px 9px; border:1px solid var(--ui-control-border); border-radius:12px; background:var(--surface); color:var(--text); font:inherit; font-size:13px; cursor:pointer; }
.gift-choice:hover,.gift-choice[aria-pressed="true"] { border-color:var(--purple); background:#30263c; }
.gift-symbol { font-size:28px; line-height:1.35; }
.gift-stock { position:absolute; top:4px; inset-inline-end:7px; }
.gift-choice small,.gift-selection small { color:var(--muted); font-size:11px; }
.gift-selection { display:flex; align-items:center; justify-content:space-between; padding:10px 12px; border-radius:10px; background:var(--surface); }
.gift-selection small { display:block; }
.gift-price { display:block; margin-top:2px; color:var(--gold); font-size:14px; font-weight:600; }
.gift-growth { color:var(--purple); font-size:21px; line-height:1.25; text-align:end; }
.gift-balances { display:flex; flex-wrap:wrap; justify-content:space-between; gap:6px 14px; color:var(--muted); font-size:12px; }
.gift-balances strong { color:var(--text); }
.gift-rule { margin:0; font-size:13px; color:var(--gold); }
.gift-actions { display:grid; grid-template-columns:minmax(0,1.2fr) minmax(0,1fr); gap:8px; }
.gift-actions .ui-button { font-size:13px; padding-inline:6px; }
.wallet-balances { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:12px; }
.wallet-card { display:grid; grid-template-rows:auto 1fr auto; gap:7px; min-height:138px; padding:13px; border:1px solid var(--ui-control-border); border-radius:12px; background:var(--ui-panel-raised); }
.wallet-primary { border-color:#745d9388; background:linear-gradient(130deg,#342942,var(--ui-panel-raised)); }
.wallet-title { display:flex; align-items:center; flex-wrap:wrap; gap:3px; color:var(--muted); font-size:12px; }
.wallet-title :deep(.rule-hint) { margin:0; }
.wallet-card strong { color:var(--text); font-size:clamp(19px,2.4vw,28px); line-height:1.2; overflow-wrap:anywhere; }
.wallet-card strong small { font-size:12px; color:var(--muted); font-weight:400; white-space:nowrap; }
.wallet-card .ui-button { justify-self:start; padding-inline:0; }
.asset-gifts { display:grid; gap:10px; }
.account-assets .asset-gifts { grid-template-columns:repeat(3,minmax(0,1fr)); }
.asset-gift { display:grid; grid-template-columns:auto minmax(0,1fr) auto; align-items:center; gap:8px; padding:9px; border-radius:9px; background:var(--ui-panel-raised); }
.account-assets .asset-gift { grid-template-columns:auto minmax(0,1fr); border:1px solid var(--ui-control-border); border-radius:12px; padding:12px; }
.account-assets .asset-gift .assets-actions { grid-column:2; }
.account-assets .assets-actions .ui-button { padding-inline:0; }
.asset-icon { display:grid; place-items:center; font-size:24px; }
.account-assets .asset-icon { width:42px; height:42px; border-radius:10px; background:#34283d; }
.asset-gift small { display:block; color:var(--muted); font-size:12px; margin-top:3px; }
.asset-stock { font-size:12px; color:var(--purple); white-space:nowrap; }
.asset-confirm p { margin:0; }
.asset-total { display:flex; justify-content:space-between; gap:8px; padding:12px 0 3px; border-top:1px solid var(--ui-control-border); }
.gift-confirm { gap:8px; font-size:13px; }
.gift-confirm .asset-total { padding-top:8px; }
.asset-confirm-actions { display:flex; gap:8px; }
.asset-confirm-actions .ui-button-primary { flex:1; min-width:0; }
@media (max-width:900px) { .wallet-balances { grid-template-columns:repeat(2,minmax(0,1fr)); } }
@media (max-width:1050px) { .account-assets .asset-gifts { grid-template-columns:repeat(2,minmax(0,1fr)); } }
@media (max-width:480px) {
  .wallet-balances { gap:8px; }
  .wallet-card { min-height:108px; gap:4px; padding:8px; }
  .asset-gift { grid-template-columns:auto minmax(0,1fr); }
  .asset-gift .assets-actions { grid-column:2; }
  .account-assets .asset-gifts { grid-template-columns:minmax(0,1fr); }
}
@media (max-width:360px) {
  .gift-picker { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .gift-actions { grid-template-columns:1fr; }
}
</style>
