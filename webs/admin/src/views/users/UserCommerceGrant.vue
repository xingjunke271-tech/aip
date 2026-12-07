<script setup lang="ts">
import {computed,ref} from 'vue';
import {ElMessage} from 'element-plus';
import type {AdminCommerceGrant,CommerceOrder,ManagedUser,MembershipPeriod,MembershipTier} from '@aip/contracts';
import {adminRequest} from '../../api/admin-api';
import {adminDate} from '../../utils/admin-format';
import AdminButton from '../../components/admin/AdminButton.vue';
import AdminActions from '../../components/admin/AdminActions.vue';

const props=defineProps<{user:ManagedUser;disabled:boolean}>();
const emit=defineEmits<{updated:[userId:string]}>();
const kind=ref<AdminCommerceGrant['kind']>('recharge');
const open=ref(false);
const saving=ref(false);
const stars=ref<number>();
const tier=ref<MembershipTier>('plus');
const months=ref<MembershipPeriod>(1);
const reason=ref('');
const validStars=computed(()=>typeof stars.value==='number' && Number.isInteger(stars.value) && stars.value>=1 && stars.value<=1000000);
let attempt:{key:string;id:string}|undefined;

// 打开充值或开通会员弹窗，并保留未确认的同内容提交编号供重试。
function show(operation:AdminCommerceGrant['kind']) {
  kind.value=operation;
  stars.value=undefined;
  tier.value='plus';
  months.value=1;
  reason.value='';
  open.value=true;
}

// 提交当前用户的充值或会员开通，成功后刷新资料。
async function submit() {
  if (saving.value || !reason.value.trim() || (kind.value==='recharge' && !validStars.value)) return;
  const userId=props.user.id;
  const data=kind.value==='recharge'
    ? {kind:'recharge' as const,stars:stars.value!,reason:reason.value.trim()}
    : {kind:'membership' as const,tier:tier.value,months:months.value,reason:reason.value.trim()};
  const key=JSON.stringify({userId,...data});
  saving.value=true;
  try {
    if (attempt?.key!==key) attempt={key,id:crypto.randomUUID()};
    const {data:order}=await adminRequest<{data:CommerceOrder}>(`/users/${userId}/commerce-grants`,{...data,requestId:attempt.id});
    attempt=undefined;
    open.value=false;
    if (!order.term) ElMessage.success(`已充值 ${order.quote.stars} 星币`);
    else if (new Date(order.term.startAt).getTime()>Date.now()) ElMessage.success(`会员将于 ${adminDate(order.term.startAt)} 生效`);
    else ElMessage.success('会员已开通');
    emit('updated',userId);
  } catch (error) {
    ElMessage.error(error instanceof Error?error.message:'操作失败，请稍后重试');
  } finally { saving.value=false; }
}
</script>

<template>
  <AdminActions>
    <AdminButton type="primary" :disabled="disabled || saving" @click="show('recharge')">星币充值</AdminButton>
    <AdminButton type="primary" plain :disabled="disabled || saving" @click="show('membership')">开通会员</AdminButton>
  </AdminActions>
  <el-dialog v-model="open" append-to-body :title="kind==='recharge'?'星币充值':'开通会员'" width="min(460px, calc(100% - 32px))"
    :show-close="!saving" :close-on-press-escape="!saving" :close-on-click-modal="false">
    <el-form label-position="top" :disabled="saving" @submit.prevent="submit">
      <el-form-item label="用户">{{ user.email }}</el-form-item>
      <el-form-item v-if="kind==='recharge'" label="充值数量（星币）" required>
        <el-input-number v-model="stars" :min="1" :max="1000000" :precision="0" :controls="false" placeholder="输入星币数量" />
      </el-form-item>
      <template v-else>
        <el-form-item label="会员等级" required>
          <el-radio-group v-model="tier"><el-radio-button value="plus">PLUS</el-radio-button><el-radio-button value="plusx5">PLUS ×5</el-radio-button></el-radio-group>
        </el-form-item>
        <el-form-item label="会员周期" required>
          <el-radio-group v-model="months"><el-radio-button :value="1">月卡</el-radio-button><el-radio-button :value="3">季卡</el-radio-button><el-radio-button :value="12">年卡</el-radio-button></el-radio-group>
        </el-form-item>
        <p v-if="user.membership || user.upcomingMembership?.length" class="grant-note">新会员会在现有和已排期的会员到期后生效。</p>
      </template>
      <el-form-item label="操作原因" required>
        <el-input v-model="reason" type="textarea" :rows="2" maxlength="200" show-word-limit placeholder="仅后台可见" />
      </el-form-item>
    </el-form>
    <template #footer>
      <AdminButton :disabled="saving" @click="open=false">取消</AdminButton>
      <AdminButton type="primary" :loading="saving" :disabled="!reason.trim() || (kind==='recharge' && !validStars)" @click="submit">
        {{ kind==='recharge'?'确认充值':'确认开通' }}
      </AdminButton>
    </template>
  </el-dialog>
</template>

<style scoped>
.grant-note { margin:0 0 14px; color:var(--el-text-color-secondary); }
</style>
