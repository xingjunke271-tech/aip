<script setup lang="ts">
import { ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import type { MembershipPackage, RechargePackage } from '@aip/contracts';
import { adminRequest } from '../../api/admin-api';
import AdminButton from '../../components/admin/AdminButton.vue';
import AdminTable from '../../components/admin/AdminTable.vue';
import AdminToolbar from '../../components/admin/AdminToolbar.vue';

const props=defineProps<{kind:'recharge'|'membership';permissions:string[];refreshKey:number;mobile:boolean}>();
const recharges=ref<RechargePackage[]>([]);
const memberships=ref<MembershipPackage[]>([]);
const rechargeDraft=ref<RechargePackage>();
const memberDraft=ref<MembershipPackage>();
const rechargePrice=ref<number>();
const plusPrice=ref<number>();
const plusx5Price=ref<number>();
const editorOpen=ref(false);
const loading=ref(false);
const saving=ref(false);
const error=ref('');
const names={1:'月卡',3:'季卡',12:'年卡'};
const path='/commerce/'+props.kind+'-packages';
let generation=0;

// 读取当前类型的套餐。
async function load(interaction=false) {
  const call=++generation;
  loading.value=true;error.value='';
  try {
    if (props.kind==='recharge') {
      const {data}=await adminRequest<{data:RechargePackage[]}>(path);
      if (call===generation) recharges.value=data;
    } else {
      const {data}=await adminRequest<{data:{packages:MembershipPackage[]}}>(path);
      if (call===generation) memberships.value=data.packages;
    }
  } catch (failure) {
    if (call!==generation) return;
    const message=failure instanceof Error?failure.message:'加载失败';
    if (interaction) ElMessage.error(message); else error.value=message;
  } finally { if (call===generation) loading.value=false; }
}

function editRecharge(row?:RechargePackage) {
  rechargeDraft.value=row?{...row}:{id:'',name:'',stars:100,priceCents:1000,enabled:true,version:0};
  rechargePrice.value=rechargeDraft.value.priceCents/100;
  editorOpen.value=true;
}

function editMembership(row:MembershipPackage) {
  memberDraft.value={...row};
  plusPrice.value=row.plusPriceCents/100;plusx5Price.value=row.plusx5PriceCents/100;
  editorOpen.value=true;
}

// 保存已核对的后台配置并重新读取最新版本。
async function save() {
  if (saving.value) return;
  const pack=rechargeDraft.value;
  const plan=memberDraft.value;
  let payload:object;
  if (props.kind==='membership' && plan && plusPrice.value && plusx5Price.value) {
    payload={months:plan.months,version:plan.version,
      plusPriceCents:Math.round(plusPrice.value*100),plusx5PriceCents:Math.round(plusx5Price.value*100)};
  } else if (props.kind==='recharge' && pack && rechargePrice.value && pack.name.trim()) {
    const fields={name:pack.name,stars:pack.stars,priceCents:Math.round(rechargePrice.value*100),enabled:pack.enabled};
    payload=pack.id?{...fields,id:pack.id,version:pack.version}:fields;
  } else {
    ElMessage.error(props.kind==='membership'?'请填写两档会员的售价':'请填写套餐名称与售价');
    return;
  }
  saving.value=true;
  try {
    await adminRequest(path,payload);
    editorOpen.value=false;
    ElMessage.success('已保存');
    await load(true);
  } catch (failure) { ElMessage.error(failure instanceof Error?failure.message:'保存失败'); }
  finally { saving.value=false; }
}

watch(()=>props.refreshKey,(value,previous)=>{void load(previous!==undefined && value!==previous);},{immediate:true});
</script>

<template>
  <el-card shadow="never">
    <el-alert v-if="error" :title="error" type="error" :closable="false" class="page-alert" />
    <AdminToolbar v-if="kind==='recharge' && permissions.includes('commerce.write')">
      <AdminButton type="primary" @click="editRecharge()">新增套餐</AdminButton>
    </AdminToolbar>
    <AdminTable v-if="kind==='recharge'" :data="recharges" row-key="id" :loading="loading" empty-text="暂无套餐">
      <el-table-column prop="name" label="套餐名称" min-width="135" />
      <el-table-column label="售价" min-width="110"><template #default="{row}">¥{{ row.priceCents/100 }}</template></el-table-column>
      <el-table-column prop="stars" label="充值星币" min-width="110" />
      <el-table-column label="状态" width="100"><template #default="{row}"><el-tag :type="row.enabled?'success':'info'">{{ row.enabled?'已上架':'已下架' }}</el-tag></template></el-table-column>
      <el-table-column v-if="permissions.includes('commerce.write')" label="操作" width="84"><template #default="{row}"><AdminButton link type="primary" @click="editRecharge(row)">编辑</AdminButton></template></el-table-column>
    </AdminTable>
    <AdminTable v-else :data="memberships" row-key="months" :loading="loading" empty-text="暂无套餐">
      <el-table-column label="周期" width="90"><template #default="{row}">{{ names[row.months as keyof typeof names] }}</template></el-table-column>
      <el-table-column label="PLUS" min-width="95"><template #default="{row}">¥{{ row.plusPriceCents/100 }}</template></el-table-column>
      <el-table-column label="PLUS ×5" min-width="95"><template #default="{row}">¥{{ row.plusx5PriceCents/100 }}</template></el-table-column>
      <el-table-column label="状态" width="94"><template #default="{row}"><el-tag :type="row.enabled?'success':'info'">{{ row.enabled?'已上架':'已下架' }}</el-tag></template></el-table-column>
      <el-table-column v-if="permissions.includes('commerce.write')" label="操作" width="84"><template #default="{row}"><AdminButton link type="primary" @click="editMembership(row)">编辑</AdminButton></template></el-table-column>
    </AdminTable>
  </el-card>
  <el-dialog v-model="editorOpen" width="min(420px, calc(100vw - 32px))" align-center
    :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving"
    :title="kind==='membership'?'编辑'+(memberDraft?names[memberDraft.months]:'会员套餐'):rechargeDraft?.id?'编辑充值套餐':'新增充值套餐'">
    <el-form v-if="kind==='recharge' && rechargeDraft" label-position="top" @submit.prevent="save()">
      <el-form-item label="套餐名称" required><el-input v-model.trim="rechargeDraft.name" maxlength="40" /></el-form-item>
      <el-form-item label="售价（元）" required><el-input-number v-model="rechargePrice" :min="0.01" :max="100000" :precision="2" :controls="false" /></el-form-item>
      <el-form-item label="充值星币" required><el-input-number v-model="rechargeDraft.stars" :min="1" :max="1000000" :precision="0" :controls="false" /></el-form-item>
      <el-form-item label="上架"><el-switch v-model="rechargeDraft.enabled" /></el-form-item>
    </el-form>
    <el-form v-if="kind==='membership' && memberDraft" label-position="top" @submit.prevent="save()">
      <el-form-item label="PLUS 售价（元）" required><el-input-number v-model="plusPrice" :min="0.01" :max="100000" :precision="2" :controls="false" /></el-form-item>
      <el-form-item label="PLUS ×5 售价（元）" required><el-input-number v-model="plusx5Price" :min="0.01" :max="100000" :precision="2" :controls="false" /></el-form-item>
    </el-form>
    <template #footer>
      <AdminButton :disabled="saving" @click="editorOpen=false">取消</AdminButton>
      <AdminButton type="primary" :loading="saving" @click="save()">保存</AdminButton>
    </template>
  </el-dialog>
</template>
