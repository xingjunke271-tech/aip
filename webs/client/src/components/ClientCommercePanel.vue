<script setup lang="ts">
import { clientLanguage } from '../locales/client-language';
import { clientText as ct } from '../locales/client';

import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { CommerceOffer } from '@aip/contracts';
import { clientAccount, clientErrorCode, newClientRequestId, submitCheckout } from '../api/client-api';
import { accountOverview as commerce, accountOverviewError as error, accountOverviewLoading as loading, refreshClientOverview as load, updateClientOverview } from '../state/client-account-state';
import { showClientToast } from '../state/client-toast';
import { clientCommerceRequest } from '../state/client-commerce-dialog';
import ClientButton from './ClientButton.vue';
import ClientDialog from './ClientDialog.vue';
import ClientPurchaseChoices from './ClientPurchaseChoices.vue';
import UiIcon from './UiIcon.vue';

const route=useRoute();
const router=useRouter();
const mode=ref<'membership'|'recharge'>();
const selected=ref('');
const selectedTier=ref<CommerceOffer['tier']>();
const open=ref(false);
const busy=ref(false);
const pending=new Map<string,string>();
const plans=computed(()=>commerce.value?.offers.filter(offer=>offer.tier)??[]);
const packs=computed(()=>commerce.value?.offers.filter(offer=>!offer.tier)??[]);
const tiers=computed(()=>[
  {id:'plus',name:'PLUS',offers:plans.value.filter(offer=>offer.tier==='plus')},
  {id:'plusx5',name:'PLUS ×5',offers:plans.value.filter(offer=>offer.tier==='plusx5')},
]);
const eligible=computed(()=>mode.value==='recharge'?packs.value:plans.value.filter(offer=>offer.tier===selectedTier.value));
const chosen=computed(()=>eligible.value.find(offer=>offer.id===selected.value));
const periodNames={1:'月卡',3:'季卡',12:'年卡'};
const options=computed(()=>eligible.value.map(offer=>({id:offer.id,
  title:offer.months?ct(periodNames[offer.months]):ct('{0} 星币',offer.stars?.toLocaleString(clientLanguage.value)), detail:money(offer.priceCents)})));
const memberOrder=computed(()=>mode.value==='membership' && !!selectedTier.value);
const term=computed(()=>commerce.value?.membership);
const upgrading=computed(()=>term.value?.tier==='plus'&&selectedTier.value==='plusx5');
const membershipTiming=computed(()=>{
  if(upgrading.value)return ct('PLUS ×5 立即生效，到期后继续使用剩余 PLUS 时长。');
  if(selectedTier.value==='plusx5'&&term.value?.tier==='plusx5'&&commerce.value?.upcoming.some(item=>item.tier==='plus')){
    return ct('已购 PLUS ×5 结束后接续，PLUS 时长顺延。');
  }
  return term.value||commerce.value?.upcoming.length?ct('已购会员期限结束后生效 · 手动续费'):ct('开通后立即生效 · 手动续费');
});

function money(cents: number) { return new Intl.NumberFormat(clientLanguage.value,{style:'currency',currency:'CNY',maximumFractionDigits:2,minimumFractionDigits:cents%100?2:0}).format(cents/100); }

// 打开购买弹窗并重新加载报价。
function openOffers(value: 'membership'|'recharge') {
  if (busy.value) return;
  mode.value=value;
  selectedTier.value=undefined;
  selected.value='';
  open.value=true;
  void load();
}

// 在选择会员档位后进入月卡、季卡和年卡结算。
function chooseTier(tier: CommerceOffer['tier'], first?: CommerceOffer) {
  selectedTier.value=tier;
  selected.value=first?.id??'';
}

// 为同一笔可能已到账的请求保留标识，刷新后也能再次确认。
function requestId(key: string) {
  let saved=pending.get(key);
  try { saved??=sessionStorage.getItem(key)??undefined; } catch { /* 当前会话内仍可重试 */ }
  const id=saved??newClientRequestId();
  pending.set(key,id);
  try { sessionStorage.setItem(key,id); } catch { /* 当前会话内仍可重试 */ }
  return id;
}

function clearPending(key: string) {
  pending.delete(key);
  try { sessionStorage.removeItem(key); } catch { /* 无持久重试记录 */ }
}

// 确认订单，支付结果返回后刷新会员及钱包。
async function confirmPayment() {
  const offer=chosen.value;
  if (busy.value || !offer || !commerce.value?.checkoutEnabled) return;
  const key='aip:checkout:'+clientAccount.value?.id+':'+offer.id+':'+offer.version;
  busy.value=true;
  try {
    await updateClientOverview(()=>submitCheckout(requestId(key),offer));
    clearPending(key);
    open.value=false;
    showClientToast(offer.tier?ct('会员订单已完成'):ct('星币已到账'),'success');
  } catch (failure) {
    showClientToast(failure instanceof Error?failure.message:ct('支付失败，请重试'),'error');
    const code=clientErrorCode(failure);
    if (code==='orderConflict') clearPending(key);
    if (code==='offerChanged') {
      clearPending(key);
      selected.value='';
      await load();
    }
  } finally { busy.value=false; }
}

watch(eligible,offers=>{
  if (open.value && !offers.some(offer=>offer.id===selected.value)) selected.value=offers[0]?.id??'';
});

watch(()=>route.query.buy,value=>{
  if (value==='membership' || value==='recharge') openOffers(value);
},{immediate:true});

watch(clientCommerceRequest,value=>{
  if (!value) return;
  openOffers(value);
  clientCommerceRequest.value=undefined;
},{immediate:true});

// 新的入口可以在同一页面反复打开购买弹窗。
function cleanQuery() {
  if (route.query.buy && (route.name==='account' || route.name==='commerce-orders')) {
    const {buy:_buy,...query}=route.query;
    void router.replace({name:route.name,query});
  }
}
</script>

<template>
  <ClientDialog v-model="open" :busy="busy"
    :style="{ '--ui-dialog-width':mode==='membership' && !memberOrder?'720px':'470px' }"
    :title="memberOrder?(selectedTier==='plusx5'?'PLUS ×5':'PLUS'):mode==='membership'?ct('让每一次回应，更贴近你'):ct('充值星币')"
    @closed="cleanQuery">
    <div class="commerce-dialog">
      <p v-if="error" class="client-error" role="alert">{{ error }} <ClientButton variant="text" @click="load">{{ ct('重试') }}</ClientButton></p>
      <p v-else-if="loading && !commerce" class="client-muted" role="status">{{ ct('正在加载套餐…') }}</p>
      <p v-if="commerce && !commerce.checkoutEnabled" class="client-muted">{{ ct('当前暂不开放支付。') }}</p>
      <template v-if="mode==='membership' && !memberOrder">
        <div v-if="plans.length" class="member-offers">
          <article v-for="tier in tiers" :key="tier.id" :class="{featured:tier.id==='plusx5'}">
            <template v-if="tier.offers[0]">
              <h3><UiIcon name="crown" :size="17" /> {{ tier.name }}</h3>
              <strong class="plan-price">{{ money(tier.offers[0].priceCents) }} <small> / {{ periodNames[tier.offers[0].months!] }}</small></strong>
              <div class="plan-periods">
                <small v-for="offer in tier.offers.slice(1)" :key="offer.id">{{ periodNames[offer.months!] }} {{ money(offer.priceCents) }}</small>
              </div>
              <ClientButton variant="gold" block :disabled="!commerce?.checkoutEnabled || loading" @click="chooseTier(tier.offers[0].tier,tier.offers[0])">
                {{ term?.tier===tier.id?ct('续费'):ct('选择') }} {{ tier.name }}
              </ClientButton>
            </template>
          </article>
        </div>
        <div v-if="plans.length" class="benefit-table">
          <table>
            <thead>
              <tr>
                <th scope="col">{{ ct('会员权益') }}</th>
                <th scope="col">{{ ct('普通用户') }} <span v-if="commerce && !term" class="current-tier">{{ ct('当前') }}</span></th>
                <th scope="col">PLUS <span v-if="term?.tier==='plus'" class="current-tier">{{ ct('当前') }}</span></th>
                <th scope="col">PLUS ×5 <span v-if="term?.tier==='plusx5'" class="current-tier">{{ ct('当前') }}</span></th>
              </tr>
            </thead>
            <tbody>
              <tr><th scope="row">{{ ct('每日聊天额度') }}</th><td>{{ ct('0 条') }}</td>
                <td v-for="tier in tiers" :key="tier.id">{{ tier.offers[0]?.dailyChats ?? '—' }}{{ tier.offers[0]?ct(' 条'):'' }}</td>
              </tr>
              <tr><th scope="row">{{ ct('聊天模型') }}</th><td>{{ ct('通用模型') }}</td><td colspan="2">{{ ct('高级模型 · 优先队列') }}</td></tr>
              <tr><th scope="row">{{ ct('签到奖励') }}</th><td>{{ ct('聊天额度') }}</td><td>{{ ct('心动券') }}</td><td>{{ ct('5 倍心动券') }}</td></tr>
              <tr><th scope="row">{{ ct('角色市场') }}</th><td>—</td><td>{{ ct('浏览、购买') }}</td><td>{{ ct('浏览、购买、出售') }}</td></tr>
            </tbody>
          </table>
        </div>
        <p v-if="commerce && !plans.length" class="client-muted">{{ ct('暂无可购买套餐。') }}</p>
        <RouterLink :to="{name:'check-in'}" class="ui-button ui-button-text signup-link" @click="open=false"><UiIcon name="gift" :size="16" /> {{ ct('查看签到奖励') }} <UiIcon name="arrow" :size="15" /></RouterLink>
      </template>
      <template v-else>
        <ClientPurchaseChoices v-if="options.length" v-model="selected" :label="memberOrder?ct('会员周期'):ct('充值套餐')" :options="options" :disabled="busy || loading || !commerce?.checkoutEnabled" />
        <template v-if="chosen">
          <div v-if="memberOrder" class="checkout-row">
            <span>{{ ct('每日聊天额度') }}</span><strong>{{ chosen.dailyChats }} {{ ct('条') }}</strong>
          </div>
          <div class="checkout-row checkout-total"><span>{{ ct('合计') }}</span><strong>{{ money(chosen.priceCents) }}</strong></div>
          <p v-if="memberOrder" class="client-muted">{{ membershipTiming }}</p>
        </template>
        <p v-if="commerce && !options.length" class="client-muted">{{ ct('暂无可购买套餐。') }}</p>
        <div class="checkout-actions">
          <ClientButton v-if="memberOrder" :disabled="busy" @click="chooseTier(undefined)">{{ ct('返回') }}</ClientButton>
          <ClientButton :variant="memberOrder?'gold':'primary'" block :loading="busy" :disabled="!chosen || loading || !commerce?.checkoutEnabled" @click="confirmPayment">
            {{ memberOrder?(upgrading?ct('确认升级'):term?.tier===selectedTier?ct('确认续费'):ct('确认开通')):ct('确认充值') }}
          </ClientButton>
        </div>
      </template>
    </div>
  </ClientDialog>
</template>

<style scoped>
.commerce-dialog { display:grid; gap:13px; }
.commerce-dialog p { margin:0; font-size:13px; }
.checkout-actions { display:flex; gap:8px; }
.checkout-actions button:first-child:not(:only-child) { flex:none; }
.checkout-row { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 0; color:var(--muted); }
.checkout-row strong { color:var(--text); }
.checkout-total { border-top:1px solid var(--ui-control-border); padding-top:12px; }
.checkout-total strong { font-size:21px; color:var(--gold); }
.member-offers { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; }
.member-offers article { display:grid; align-content:start; gap:9px; min-width:0; padding:14px; border:1px solid var(--ui-control-border); border-radius:12px; background:var(--ui-panel-raised); }
.member-offers article.featured { border-color:#aa7f5577; background:linear-gradient(145deg,#3a2a35,#252131); }
.member-offers h3 { display:flex; align-items:center; gap:5px; margin:0; color:var(--gold); font-size:15px; }
.plan-price { font-size:clamp(18px,4vw,28px); line-height:1.25; overflow-wrap:anywhere; }
.plan-price small,.plan-periods { font-size:12px; font-weight:400; color:var(--muted); }
.plan-periods { display:flex; flex-wrap:wrap; gap:2px 9px; min-height:30px; }
.benefit-table { overflow-x:auto; }
.benefit-table table { width:100%; border-collapse:collapse; font-size:13px; }
.benefit-table th,.benefit-table td { padding:8px 6px; border-bottom:1px solid var(--ui-control-border); text-align:start; overflow-wrap:anywhere; }
.current-tier { display:inline-block; margin-inline-start:3px; padding:1px 5px; border-radius:5px; background:#e4c39720; color:var(--gold); font-size:10px; white-space:nowrap; vertical-align:1px; }
.benefit-table thead { background:var(--ui-panel-raised); }
.benefit-table small { display:block; color:var(--muted); }
.signup-link { justify-self:start; padding-inline:0; }
@media (max-width:480px) {
  .member-offers article { padding:10px; }
  .member-offers button { min-height:36px; font-size:12px; padding-inline:4px; }
  .benefit-table table { font-size:12px; }
}
</style>
