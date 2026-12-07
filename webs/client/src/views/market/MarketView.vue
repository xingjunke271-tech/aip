<script setup lang="ts">
import { computed,reactive,ref,watch } from 'vue';
import { useRoute,useRouter } from 'vue-router';
import type { ClientMarketAction,ClientMarketOffer } from '@aip/contracts';
import { clientErrorCode,newClientRequestId,readClientMarket,submitClientMarketAction } from '../../api/client-api';
import { chatConnected,marketUpdateSequence } from '../../api/client-chat-socket';
import { accountRealtime,refreshClientOverview } from '../../state/client-account-state';
import { showClientCommerce } from '../../state/client-commerce-dialog';
import { showClientPurchase } from '../../state/client-purchase-dialog';
import { clientLanguage } from '../../locales/client-language';
import { clientText as ct } from '../../locales/client';
import ClientButton from '../../components/ClientButton.vue';
import ClientDialog from '../../components/ClientDialog.vue';
import UiIcon from '../../components/UiIcon.vue';

const route=useRoute();
const router=useRouter();
const recordsOpen=computed({
  get:()=>route.query.tab==='mine',
  set:(open:boolean)=>{void router.replace({query:{...route.query,tab:open?'mine':undefined}});},
});
const pendingCount=computed(()=>accountRealtime.value?.marketPendingRequests??0);
const pendingBadge=computed(()=>pendingCount.value>99?'99+':pendingCount.value);
const market=reactive({records:[] as ClientMarketOffer[],nextPage:1 as number|null,loading:false,error:'',revision:0});
const mine=reactive({records:[] as ClientMarketOffer[],nextPage:1 as number|null,loading:false,error:'',revision:0});
const member=ref<boolean>();
const submitting=ref(false);
const operationError=ref('');
const insufficientFunds=ref(false);
const actionLabels={withdraw:'撤回挂牌',accept:'同意申请',reject:'拒绝申请',cancel:'撤回申请',buy:'确认购买'};
type ConfirmKind = keyof typeof actionLabels;
type Form = { action:{kind:ConfirmKind;offerId:string};offer:ClientMarketOffer };
const form=ref<Form>();
let operation:{signature:string;id:string}|undefined;

const assetBalance=computed(()=>accountRealtime.value?.assets);
const available=computed(()=>(assetBalance.value?.paid??0)+(assetBalance.value?.withdrawable??0));
const hasFunds=computed(()=>form.value?.action.kind!=='buy'||
  (!insufficientFunds.value && (!assetBalance.value||available.value>=(form.value.offer.price??0))));
const formOpen=computed({get:()=>!!form.value,set:(value:boolean)=>{if(!value)closeForm();}});
const statusLabels={open:'已发布',pending:'待处理',accepted:'待付款',rejected:'已拒绝',cancelled:'已撤回',withdrawn:'已下架',sold:'已成交',expired:'已失效'};
const title=computed(()=>form.value ? ct(actionLabels[form.value.action.kind]) : '');

// 分别加载市场与个人记录，忽略同一列表已经过期的请求。
async function load(scope:'market'|'mine',reset=false) {
  const list=scope==='mine'?mine:market;
  if(!reset&&(list.loading||list.nextPage===null))return;
  const revision=++list.revision;
  const page=reset?1:list.nextPage!;
  if(reset){list.records=[];list.nextPage=1;}
  list.loading=true;
  list.error='';
  try{
    const result=await readClientMarket(scope,page,scope==='market'?'sale':'all');
    if(revision!==list.revision)return;
    member.value=result.member;
    list.records.push(...result.data.filter(offer=>offer.kind!=='share'));
    list.nextPage=result.pagination.nextPage;
  }catch(error){
    if(revision===list.revision)list.error=error instanceof Error?error.message:ct('加载失败');
  }finally{if(revision===list.revision)list.loading=false;}
}

function ask(kind:ConfirmKind,offer:ClientMarketOffer) {
  form.value={action:{kind,offerId:offer.id},offer};
  insufficientFunds.value=false;
  operation=undefined;
  operationError.value='';
  if(kind==='buy')void refreshClientOverview();
}

function closeForm() {
  if(submitting.value)return;
  form.value=undefined;
}

// 确认操作后刷新当前视图，重试同一个操作沿用原请求编号。
async function confirm() {
  const action:ClientMarketAction|undefined=form.value?.action;
  if(!action||submitting.value||!hasFunds.value)return;
  const signature=JSON.stringify(action);
  if(operation?.signature!==signature)operation={signature,id:newClientRequestId()};
  submitting.value=true;
  operationError.value='';
  try{
    const {data}=await submitClientMarketAction(operation.id,action);
    submitting.value=false;
    closeForm();
    if(action.kind==='buy'){
      void refreshClientOverview();
      await router.push({name:'chat',params:{id:data.characterId}});
    }else{
      if(action.kind==='withdraw')void load('market',true);
      if(recordsOpen.value)await load('mine',true);
    }
  }catch(error){
    operationError.value=error instanceof Error?error.message:ct('操作失败，请稍后再试。');
    if(clientErrorCode(error)==='marketBalanceLow'){
      insufficientFunds.value=true;
      await refreshClientOverview();
    }
  }
  finally{submitting.value=false;}
}

watch(available,(value,previous)=>{if(value>previous)insufficientFunds.value=false;});
watch(recordsOpen,open=>{if(open)void load('mine',true);});
watch(clientLanguage,()=>{
  void load('market',true);
  if(recordsOpen.value)void load('mine',true);
},{immediate:true});
watch(()=>accountRealtime.value?.membership?.tier,()=>{
  if(member.value===undefined)return;
  void load('market',true);
  if(recordsOpen.value)void load('mine',true);
});
watch([marketUpdateSequence,chatConnected],([,connected])=>{
  if(connected&&recordsOpen.value)void load('mine',true);
});
</script>

<template>
  <main class="client-market">
    <header class="market-header">
      <div class="market-heading">
        <h1>{{ ct('让心动，开启新的篇章') }}<span>.</span></h1>
        <p class="client-muted">{{ ct('遇见已经完全攻略的角色，即刻开始专属陪伴。') }}</p>
      </div>
      <ClientButton size="small" aria-haspopup="dialog" :aria-expanded="recordsOpen"
        :aria-label="pendingCount ? ct('挂牌与申请')+' · '+ct('{0} 条待处理购买申请',pendingBadge) : undefined" @click="recordsOpen=true">
        {{ ct('挂牌与申请') }}
        <span v-if="pendingCount" class="market-pending-badge" aria-hidden="true">{{ pendingBadge }}</span>
      </ClientButton>
    </header>
    <section v-if="member===false" class="ui-panel market-gate">
      <span class="market-gate-icon"><UiIcon name="lock" :size="30" /></span>
      <h2>{{ ct('角色市场仅限付费会员') }}</h2>
      <ClientButton variant="gold" @click="showClientCommerce('membership')">{{ ct('对比会员权益') }}<UiIcon name="arrow" :size="16" /></ClientButton>
      <RouterLink class="ui-button ui-button-text" :to="{name:'discover'}">{{ ct('发现公开角色') }}</RouterLink>
    </section>
    <div v-if="market.records.length" class="market-grid">
      <article v-for="offer in market.records" :key="offer.id" class="ui-panel market-card">
        <div class="market-cover">
          <img v-if="offer.coverUrl" :src="offer.coverUrl" :alt="offer.name" loading="lazy" />
          <UiIcon v-else name="user" :size="36" />
          <span class="ui-tag ui-tone-gold market-kind">{{ ct('出售') }}</span>
          <span class="ui-tag ui-tone-accent market-affinity"><UiIcon name="heart" :size="14" />100%</span>
        </div>
        <div class="market-info">
          <div class="market-card-heading">
            <h2>{{ offer.name }}</h2>
            <span v-if="offer.occupation" class="client-muted">{{ offer.occupation }}</span>
          </div>
          <ClientButton v-if="!offer.mine" size="small" variant="text" class="market-request" aria-haspopup="dialog"
            @click="showClientPurchase({id:offer.characterId,name:offer.name})">
            {{ ct('向持有人申请购买') }}<UiIcon name="arrow" :size="14"/>
          </ClientButton>
          <p v-if="offer.signature" class="market-signature client-muted">{{ offer.signature }}</p>
          <div class="market-card-footer">
            <span v-if="offer.price!==null" class="listing-price">
              <UiIcon name="coin" :size="19" /> <strong>{{ offer.price.toLocaleString(clientLanguage) }}</strong> <small>{{ ct('星币') }}</small>
            </span>
            <ClientButton v-if="offer.mine" size="small" aria-haspopup="dialog" @click="recordsOpen=true">{{ ct('我的挂牌') }}</ClientButton>
            <ClientButton v-else size="small" variant="primary" @click="ask('buy',offer)">
              {{ ct('了解并购买') }}<UiIcon name="arrow" :size="16"/>
            </ClientButton>
          </div>
        </div>
      </article>
    </div>
    <p v-if="market.loading" class="client-muted" role="status">{{ ct('正在加载…') }}</p>
    <div v-else-if="market.error" class="client-error" role="alert">{{ market.error }} <ClientButton variant="text" @click="load('market')">{{ ct('重试') }}</ClientButton></div>
    <div v-else-if="!market.records.length&&market.nextPage===null&&member" class="ui-panel ui-empty">
      <UiIcon name="store" :size="27" />
      <p>{{ ct('暂无市场挂牌') }}</p>
    </div>
    <ClientButton v-else-if="market.nextPage!==null&&market.nextPage>1" @click="load('market')">{{ ct('加载更多') }}</ClientButton>

    <ClientDialog v-model="recordsOpen" :title="ct('我的挂牌与申请')" class="market-records-dialog">
      <div class="market-records">
        <article v-for="offer in mine.records" :key="offer.id" class="ui-panel market-card">
          <div class="market-cover">
            <img v-if="offer.coverUrl" :src="offer.coverUrl" :alt="offer.name" loading="lazy" />
            <UiIcon v-else name="user" :size="30" />
          </div>
          <div class="market-info">
            <div class="market-card-heading">
              <h2>{{ offer.name }}</h2>
              <span class="client-muted">{{ ct(offer.kind==='request'?'购买申请':'出售') }}</span>
            </div>
            <div class="market-record-details">
              <p class="client-muted">{{ ct(statusLabels[offer.status]) }}<template v-if="offer.kind==='request'"> · {{ ct(offer.mine?'我收到的':'我发出的') }}</template></p>
              <p v-if="offer.note" class="market-request-note">{{ offer.note }}</p>
              <p v-if="offer.price!==null" class="listing-price"><UiIcon name="coin" :size="16" /> {{ ct('{0} 星币',offer.price.toLocaleString()) }}</p>
            </div>
            <div class="market-actions market-record-actions">
              <ClientButton v-if="offer.kind==='sale'&&offer.status==='open'" size="small" @click="ask('withdraw',offer)">{{ ct('撤回挂牌') }}</ClientButton>
              <template v-if="offer.kind==='request'">
                <template v-if="offer.mine&&offer.status==='pending'">
                  <ClientButton size="small" variant="primary" @click="ask('accept',offer)">{{ ct('同意申请') }}</ClientButton>
                  <ClientButton size="small" @click="ask('reject',offer)">{{ ct('拒绝申请') }}</ClientButton>
                </template>
                <template v-if="!offer.mine&&['pending','accepted'].includes(offer.status)">
                  <ClientButton v-if="offer.status==='accepted'" size="small" variant="primary" @click="ask('buy',offer)">{{ ct('确认购买') }}</ClientButton>
                  <ClientButton size="small" @click="ask('cancel',offer)">{{ ct('撤回申请') }}</ClientButton>
                </template>
              </template>
            </div>
          </div>
        </article>
        <p v-if="mine.loading" class="client-muted" role="status">{{ ct('正在加载…') }}</p>
        <div v-else-if="mine.error" class="client-error" role="alert">{{ mine.error }} <ClientButton variant="text" @click="load('mine')">{{ ct('重试') }}</ClientButton></div>
        <div v-else-if="!mine.records.length&&mine.nextPage===null" class="ui-empty">
          <UiIcon name="store" :size="27" />
          <p>{{ ct('暂无挂牌和购买申请') }}</p>
        </div>
        <ClientButton v-else-if="mine.nextPage!==null&&mine.nextPage>1" @click="load('mine')">{{ ct('加载更多') }}</ClientButton>
      </div>
    </ClientDialog>

    <ClientDialog v-model="formOpen" :title="title" :busy="submitting">
      <form v-if="form" class="market-form" @submit.prevent="confirm">
        <div class="market-trade-character">
          <span class="ui-avatar" aria-hidden="true">
            <img v-if="form.offer.coverUrl" :src="form.offer.coverUrl" alt="" />
            <template v-else>{{ form.offer.name.slice(0,1) }}</template>
          </span>
          <strong>{{ form.offer.name }}</strong>
        </div>
        <template v-if="form.action.kind==='buy'">
          <p>{{ ct('成交价格') }} · {{ ct('{0} 星币',form.offer.price?.toLocaleString()) }}</p>
          <p v-if="assetBalance" class="client-muted">{{ ct('交易可用余额') }} · {{ ct('{0} 星币',available.toLocaleString()) }}</p>
        </template>
        <p v-if="operationError" class="client-error" role="alert">{{ operationError }}</p>
        <div class="market-actions market-form-actions">
          <ClientButton @click="closeForm()">{{ ct('取消') }}</ClientButton>
          <ClientButton v-if="!hasFunds" variant="gold" @click="showClientCommerce('recharge')">{{ ct('充值星币') }}</ClientButton>
          <ClientButton v-else type="submit" variant="primary" :loading="submitting">{{ ct('确认') }}</ClientButton>
        </div>
      </form>
    </ClientDialog>
  </main>
</template>

<style scoped>
.client-market {display:grid;gap:22px}
.market-header {display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:12px}
.market-heading {display:grid;gap:6px}
.market-pending-badge {
  display:grid;place-items:center;min-width:17px;height:17px;padding-inline:4px;border-radius:999px;
  background:var(--purple);color:var(--ui-accent-ink);font-size:10px;font-weight:700;line-height:1;white-space:nowrap;
}
.market-header h1 {font-size:clamp(25px,4vw,42px);line-height:1.2}
.market-header h1 span {color:var(--purple)}
.market-card-heading,.market-actions {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.market-card-heading {justify-content:space-between}
.market-header h1,.market-header p,.market-card h2,.market-card p,.market-gate h2,.market-form p {margin:0}
.market-gate {
  display:grid;justify-items:center;gap:16px;padding:54px 18px;text-align:center;
  border-color:color-mix(in srgb,var(--gold) 32%,var(--border));
  background:radial-gradient(ellipse at top,color-mix(in srgb,var(--purple) 14%,transparent),transparent 75%),var(--surface);
}
.market-gate-icon {display:grid;place-items:center;width:70px;height:70px;border-radius:50%;background:color-mix(in srgb,var(--gold) 12%,var(--surface));color:var(--gold)}
.market-gate h2 {font-size:clamp(19px,3vw,27px)}
.market-trade-character {display:flex;align-items:center;gap:8px}
.market-grid {display:grid;gap:22px;grid-template-columns:repeat(3,minmax(0,1fr))}
.market-card {display:flex;flex-direction:column;padding:0;overflow:hidden;border-color:var(--ui-control-border);background:var(--ui-panel-raised)}
.market-cover {position:relative;height:270px;display:grid;place-items:center;overflow:hidden;background:var(--surface);color:var(--muted)}
.market-cover img {width:100%;height:100%;object-fit:cover;object-position:center 23%}
.market-kind,.market-affinity {position:absolute;background:var(--ui-control-bg);font-size:12px}
.market-kind {inset-block-start:14px;inset-inline-start:14px}
.market-affinity {inset-block-end:14px;inset-inline-end:14px;border:1px solid var(--ui-control-border)}
.market-info {display:flex;flex:1;flex-direction:column;gap:10px;padding:20px}
.market-form {display:grid;gap:10px}
.market-card-footer {margin-block-start:auto;padding-block-start:14px;border-block-start:1px solid var(--border);display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px}
.market-card h2 {font-size:23px;overflow-wrap:anywhere}
.market-card-heading span,.market-signature {font-size:12px}
.market-signature {display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.listing-price {display:flex;align-items:center;gap:6px;color:var(--gold)}
.listing-price strong {font-size:20px;font-variant-numeric:tabular-nums}
.listing-price small {color:var(--muted)}
.market-request-note {white-space:pre-wrap;overflow-wrap:anywhere}
.market-request {align-self:flex-start}
.market-records-dialog {--ui-dialog-width:640px}
.market-records {display:grid;gap:10px;padding-block-end:8px}
.market-records > p {margin:0}
.market-records .market-card {display:grid;grid-template-columns:68px minmax(0,1fr);padding:10px;gap:8px}
.market-records .market-cover {width:68px;height:auto;aspect-ratio:4/5;border-radius:8px}
.market-records .market-info {display:grid;grid-template-columns:minmax(0,1fr) auto;align-content:start;padding:0}
.market-records .market-card-heading {grid-column:1/-1}
.market-record-details {display:grid;gap:8px}
.market-record-actions {align-self:center;justify-content:flex-end}
.market-record-actions:empty {display:none}
.market-records h2 {font-size:17px}
.market-form-actions {justify-content:flex-end}
@media (max-width:1000px) {
  .market-grid {grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media (max-width:600px) {
  .market-gate {padding-block:36px}
  .market-grid {grid-template-columns:1fr}
  .market-cover {height:300px}
  .market-records .market-info {grid-template-columns:minmax(0,1fr)}
}
</style>
