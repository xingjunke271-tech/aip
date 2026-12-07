<script setup lang="ts">
import { reactive,ref } from 'vue';
import { ElMessage } from 'element-plus';
import type { ManagedCommerceOrder } from '@aip/contracts';
import { adminRequest } from '../../api/admin-api';
import { useAdminPagedList } from '../../composables/useAdminPagedList';
import { adminDate } from '../../utils/admin-format';
import AdminButton from '../../components/admin/AdminButton.vue';
import AdminPagination from '../../components/admin/AdminPagination.vue';
import AdminSearchBar from '../../components/admin/AdminSearchBar.vue';
import AdminTable from '../../components/admin/AdminTable.vue';

const props=defineProps<{refreshKey:number;mobile:boolean}>();
const filters=reactive({kind:'',keyword:'',payment:''});
const {rows,total,page,pageSize,loading,error,reload}=useAdminPagedList<ManagedCommerceOrder>('/commerce/orders',filters,()=>props.refreshKey);
const open=ref(false);
const detail=ref<ManagedCommerceOrder>();
const detailLoading=ref(false);

// 打开订单详情并读取买家及结算快照。
async function show(id:string) {
  if (detailLoading.value) return;
  detailLoading.value=true;
  try { detail.value=(await adminRequest<{data:ManagedCommerceOrder}>('/commerce/orders/'+id)).data;open.value=true; }
  catch (failure) { ElMessage.error(failure instanceof Error?failure.message:'详情加载失败'); }
  finally { detailLoading.value=false; }
}

function reset() { filters.kind='';filters.keyword='';filters.payment='';void reload(true); }
</script>

<template>
  <el-card shadow="never">
    <el-alert v-if="error" :title="error" type="error" :closable="false" class="page-alert" />
    <AdminSearchBar :loading="loading" @search="reload(true)" @reset="reset">
      <el-form-item label="订单类型"><el-select v-model="filters.kind"><el-option label="全部" value="" /><el-option label="星币充值" value="recharge" /><el-option label="会员开通／续费" value="membership" /></el-select></el-form-item>
      <el-form-item label="订单来源"><el-select v-model="filters.payment"><el-option label="全部" value="" /><el-option label="后台发放" value="admin" /><el-option label="模拟支付" value="simulation" /></el-select></el-form-item>
      <el-form-item label="关键字"><el-input v-model.trim="filters.keyword" placeholder="订单号、用户 ID 或邮箱" clearable maxlength="254" /></el-form-item>
    </AdminSearchBar>
    <AdminTable :data="rows" row-key="id" :loading="loading" empty-text="暂无充值或会员订单">
      <el-table-column label="订单号" prop="id" min-width="200" show-overflow-tooltip />
      <el-table-column label="账号" min-width="160"><template #default="{row}">{{ row.email || row.userId }}</template></el-table-column>
      <el-table-column label="商品" min-width="150"><template #default="{row}">{{ row.quote.name }}</template></el-table-column>
      <el-table-column label="订单金额" width="110"><template #default="{row}">¥{{ row.quote.priceCents/100 }}</template></el-table-column>
      <el-table-column label="订单来源" width="115"><template #default="{row}"><el-tag type="info">{{ row.payment==='admin'?'后台发放':'模拟支付' }}</el-tag></template></el-table-column>
      <el-table-column label="完成时间" min-width="165"><template #default="{row}">{{ adminDate(row.paidAt) }}</template></el-table-column>
      <el-table-column label="操作" width="82"><template #default="{row}"><AdminButton type="primary" link :disabled="detailLoading" @click="show(row.id)">详情</AdminButton></template></el-table-column>
    </AdminTable>
    <AdminPagination v-model:current-page="page" v-model:page-size="pageSize" :total="total" :disabled="loading" @current-change="reload()" @size-change="reload(true)" />
  </el-card>
  <el-drawer v-model="open" title="订单详情" :size="mobile?'100%':500">
    <el-descriptions v-if="detail" :column="1" border>
      <el-descriptions-item label="订单号">{{ detail.id }}</el-descriptions-item>
      <el-descriptions-item label="用户 ID">{{ detail.userId }}</el-descriptions-item>
      <el-descriptions-item label="用户">{{ detail.email || '—' }} {{ detail.nickname }}</el-descriptions-item>
      <el-descriptions-item label="套餐">{{ detail.quote.name }}</el-descriptions-item>
      <el-descriptions-item v-if="detail.payment!=='admin'" label="成交报价">¥{{ detail.quote.priceCents/100 }}（版本 {{ detail.quote.version }}）</el-descriptions-item>
      <el-descriptions-item label="订单来源">{{ detail.payment==='admin'?'后台发放':'模拟支付' }}</el-descriptions-item>
      <el-descriptions-item v-if="detail.operator" label="经办人">{{ detail.operator }}</el-descriptions-item>
      <el-descriptions-item v-if="detail.reason" label="操作原因">{{ detail.reason }}</el-descriptions-item>
      <el-descriptions-item label="完成时间">{{ adminDate(detail.paidAt) }}</el-descriptions-item>
      <el-descriptions-item v-if="detail.quote.stars" label="到账星币">{{ detail.quote.stars }} 星币</el-descriptions-item>
      <template v-if="detail.term">
        <el-descriptions-item label="生效时间">{{ adminDate(detail.term.startAt) }}</el-descriptions-item>
        <el-descriptions-item label="结束时间">{{ adminDate(detail.term.endAt) }}</el-descriptions-item>
        <el-descriptions-item label="每日聊天额度">{{ detail.term.dailyChats }} 条</el-descriptions-item>
        <el-descriptions-item label="签到心动券">{{ detail.term.checkInTickets }} 张</el-descriptions-item>
      </template>
    </el-descriptions>
  </el-drawer>
</template>
