<script setup lang="ts">
import { clientLanguage } from '../../locales/client-language';
import { clientText as ct } from '../../locales/client';

import { ref,onMounted } from 'vue';
import type { CommerceOrder } from '@aip/contracts';
import { listCommerceOrders } from '../../api/client-api';
import ClientButton from '../../components/ClientButton.vue';
import ClientDialog from '../../components/ClientDialog.vue';
import UiIcon from '../../components/UiIcon.vue';
import AccountEmptyState from './AccountEmptyState.vue';
const orders=ref<CommerceOrder[]>([]);
const selected=ref<CommerceOrder>();
const open=ref(false);
const page=ref(0);
const hasNext=ref(true);
const loading=ref(false);
const error=ref('');

// 分页追加本账号的订单，失败后保留已显示的记录。
async function load() {
  if (loading.value || !hasNext.value) return;
  loading.value=true; error.value='';
  try {
    const result=await listCommerceOrders(page.value+1);
    orders.value.push(...result.data.filter(item=>!orders.value.some(old=>old.id===item.id)));
    page.value++;
    hasNext.value=result.pagination.hasNext;
  } catch (failure) { error.value=failure instanceof Error?failure.message:ct('订单暂时无法加载'); }
  finally { loading.value=false; }
}

// 展示会员的本地化周期，不改写已保存的订单快照。
function orderName(order:CommerceOrder){const quote=order.quote;return quote.tier&&quote.months?(quote.tier==='plusx5'?'PLUS ×5':'PLUS')+' '+ct(({1:'月卡',3:'季卡',12:'年卡'})[quote.months]):ct(quote.name);}
onMounted(load);
</script>
<template>
  <section class="commerce-orders" :aria-label="ct('订单记录')">
    <p v-if="error" class="client-error" role="alert">{{ error }}</p>
    <AccountEmptyState v-if="!loading && !error && !orders.length" icon="book" :title="ct('暂无订单')"
      :description="ct('充值和会员订单会显示在这里。')" />
    <div v-if="orders.length" class="orders-table">
      <table :aria-label="ct('充值与会员订单')">
        <thead><tr><th scope="col">{{ ct('订单') }}</th><th scope="col">{{ ct('金额') }}</th><th scope="col">{{ ct('状态') }}</th><th scope="col">{{ ct('操作') }}</th></tr></thead>
        <tbody>
          <tr v-for="order in orders" :key="order.id">
            <td><strong>{{ orderName(order) }}</strong><small>{{ new Date(order.paidAt).toLocaleDateString(clientLanguage) }}</small></td>
            <td>{{ order.payment==='admin'?ct('后台发放'):`¥${order.quote.priceCents/100}` }}</td>
            <td><span class="order-status">{{ ct('已完成') }}</span></td>
            <td><ClientButton size="small" variant="text" @click="selected=order;open=true">{{ ct('详情') }} <UiIcon name="arrow" :size="14" /></ClientButton></td>
          </tr>
        </tbody>
      </table>
    </div>
    <ClientButton v-if="hasNext" :loading="loading" @click="load">{{ error?ct('重试'):ct('加载更多') }}</ClientButton>
  </section>
  <ClientDialog v-model="open" :title="ct('订单详情')">
    <dl v-if="selected" class="order-detail">
      <div><dt>{{ ct('商品') }}</dt><dd>{{ orderName(selected) }}</dd></div>
      <div v-if="selected.payment==='admin'"><dt>{{ ct('订单来源') }}</dt><dd>{{ ct('后台发放') }}</dd></div>
      <div v-else><dt>{{ ct('支付金额') }}</dt><dd>¥{{ selected.quote.priceCents/100 }}</dd></div>
      <div><dt>{{ ct('订单状态') }}</dt><dd><span class="order-status">{{ ct('已完成') }}</span></dd></div>
      <div v-if="selected.quote.stars"><dt>{{ ct('到账星币') }}</dt><dd>{{ selected.quote.stars }} {{ ct('星币') }}</dd></div>
      <template v-if="selected.term">
        <div><dt>{{ ct('生效时间') }}</dt><dd>{{ new Date(selected.term.startAt).toLocaleString(clientLanguage) }}</dd></div>
        <div><dt>{{ ct('结束时间') }}</dt><dd>{{ new Date(selected.term.endAt).toLocaleString(clientLanguage) }}</dd></div>
        <div><dt>{{ ct('每日聊天额度') }}</dt><dd>{{ selected.term.dailyChats }} {{ ct('条') }}</dd></div>
      </template>
      <div><dt>{{ ct('订单号') }}</dt><dd>{{ selected.id }}</dd></div>
      <div><dt>{{ selected.payment==='admin'?ct('发放时间'):ct('支付时间') }}</dt><dd>{{ new Date(selected.paidAt).toLocaleString(clientLanguage) }}</dd></div>
    </dl>
    <template #footer><ClientButton variant="primary" @click="open=false">{{ ct('完成') }}</ClientButton></template>
  </ClientDialog>
</template>
<style scoped>
.commerce-orders { display:grid; gap:10px; }
.orders-table { border-radius:12px; border:1px solid var(--ui-control-border); background:var(--ui-panel-raised); }
.orders-table table { width:100%; border-collapse:collapse; font-size:14px; }
.orders-table :is(td,th) { padding:9px 14px; text-align:start; border-bottom:1px solid var(--ui-control-border); }
.orders-table tbody tr:last-child td { border:0; }
.orders-table th,.orders-table small { color:var(--muted); }
.orders-table small { display:block; }
.orders-table td:first-child { overflow-wrap:anywhere; }
.orders-table td:not(:first-child) { white-space:nowrap; }
.order-status { display:inline-block; padding:3px 5px; border-radius:5px; background:#263b36; color:var(--ui-success); font-size:12px; }
.order-detail { display:grid; margin:0; }
.order-detail > div { display:flex; justify-content:space-between; align-items:baseline; gap:10px; padding:9px 0; border-bottom:1px solid var(--ui-control-border); }
.order-detail dt { flex:none; color:var(--muted); }
.order-detail dd { margin:0; text-align:end; min-width:0; overflow-wrap:anywhere; }
@media (max-width:520px) {
  .orders-table table { font-size:12px; }
  .orders-table :is(td,th) { padding:6px; }
  .orders-table .ui-button { padding-inline:0; }
  .orders-table .ui-button svg { display:none; }
}
</style>
