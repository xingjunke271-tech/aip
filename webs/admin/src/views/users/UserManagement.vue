<script setup lang="ts">
import {computed,onUnmounted,reactive,ref} from 'vue';
import {ElMessage,ElMessageBox,type FormInstance,type FormRules} from 'element-plus';
import type {ManagedUser} from '@aip/contracts';
import {adminRequest} from '../../api/admin-api';
import {adminDate} from '../../utils/admin-format';
import {useAdminPagedList} from '../../composables/useAdminPagedList';
import AdminSearchBar from '../../components/admin/AdminSearchBar.vue';
import AdminTable from '../../components/admin/AdminTable.vue';
import AdminPagination from '../../components/admin/AdminPagination.vue';
import AdminButton from '../../components/admin/AdminButton.vue';
import AdminActions from '../../components/admin/AdminActions.vue';
import UserCommerceGrant from './UserCommerceGrant.vue';
const props=defineProps<{permissions:string[];refreshKey:number;mobile:boolean}>();
const canWrite=computed(()=>props.permissions.includes('user.write'));const filters=reactive({keyword:'',status:''});
const canGrant=computed(()=>props.permissions.includes('commerce.grant'));
let commerceRefreshSequence=0;
const {rows,total,page,pageSize,loading,error,reload}=useAdminPagedList<ManagedUser>('/users',filters,()=>props.refreshKey);
const opened=ref(false);const detail=ref<ManagedUser|null>(null);const saving=ref(false);const changing=ref('');const form=reactive({nickname:'',signature:''});const formRef=ref<FormInstance>();const rules:FormRules={nickname:[{required:true,whitespace:true,message:'请输入昵称',trigger:'blur'}]};let detailSequence=0;
// 清理用户筛选并返回第一页。
function reset(){filters.keyword='';filters.status='';void reload(true);}
// 查询用户详情并初始化资料表单。
async function open(user:ManagedUser){const sequence=++detailSequence;try{const result=await adminRequest<{data:ManagedUser}>('/users/'+user.id);if(sequence!==detailSequence)return;detail.value=result.data;Object.assign(form,{nickname:result.data.nickname,signature:result.data.signature});opened.value=true;}catch(e){if(sequence===detailSequence)ElMessage.error(e instanceof Error?e.message:'用户详情加载失败');}}
// 到账后刷新当前用户的会员和余额，保留未保存的资料表单。
async function refreshCommerce(userId:string) {
  const sequence=detailSequence;
  const refresh=++commerceRefreshSequence;
  try {
    const {data}=await adminRequest<{data:ManagedUser}>('/users/'+userId);
    if (detailSequence===sequence && commerceRefreshSequence===refresh && detail.value?.id===userId) {
      const {starBalance,membership,upcomingMembership,trialEndsAt}=data;
      Object.assign(detail.value,{starBalance,membership,upcomingMembership,trialEndsAt});
    }
  } catch(error) {
    if (detailSequence===sequence && commerceRefreshSequence===refresh) ElMessage.error(error instanceof Error?error.message:'用户详情刷新失败');
  }
}
// 保存昵称及签名，用户身份和邮箱信息保持只读。
async function save(){if(saving.value||!detail.value||!await formRef.value?.validate().catch(()=>false))return;saving.value=true;try{await adminRequest('/users/'+detail.value.id+'/profile',{version:detail.value.version,...form});opened.value=false;ElMessage.success('用户资料已保存');await reload();}catch(e){ElMessage.error(e instanceof Error?e.message:'保存失败');}finally{saving.value=false;}}
// 确认封禁或解封，封禁原因必填，由服务端撤销用户会话。
async function changeStatus(user:ManagedUser){if(changing.value)return;let reason='';try{if(user.status==='active'){const result=await ElMessageBox.prompt('填写封禁原因，封禁后用户会话将失效。','封禁用户',{inputType:'textarea',confirmButtonText:'封禁',cancelButtonText:'取消',
  // 校验封禁原因不为空并限制长度。
  inputValidator(value){return !!value?.trim()&&value.trim().length<=500||'请填写 1–500 字封禁原因';}
});reason=result.value.trim();}else await ElMessageBox.confirm('确认解除该用户的封禁？旧会话不会恢复。','解封用户',{confirmButtonText:'解封',cancelButtonText:'取消'});}catch{return;}if(changing.value)return;changing.value=user.id;try{await adminRequest('/users/'+user.id+'/status',{version:user.version,status:user.status==='active'?'banned':'active',reason});opened.value=false;ElMessage.success(user.status==='active'?'用户已封禁':'用户已解封');await reload();}catch(e){ElMessage.error(e instanceof Error?e.message:'操作失败');}finally{changing.value='';}}
onUnmounted(()=>{detailSequence++;});
</script>
<template>
  <el-card shadow="never"><el-alert v-if="error" :title="error" type="error" :closable="false" class="page-alert" />
    <AdminSearchBar :loading="loading" @search="reload(true)" @reset="reset"><el-form-item label="关键词"><el-input v-model="filters.keyword" placeholder="昵称、邮箱或用户 ID" maxlength="100" clearable /></el-form-item><el-form-item label="状态"><el-select v-model="filters.status" placeholder="全部状态"><el-option label="全部" value="" /><el-option label="正常" value="active" /><el-option label="已封禁" value="banned" /></el-select></el-form-item></AdminSearchBar>
    <AdminTable :data="rows" :loading="loading" empty-text="暂无用户"><el-table-column label="用户" min-width="190"><template #default="{row}"><strong>{{row.nickname||'—'}}</strong><small class="user-email">{{row.email}}</small></template></el-table-column><el-table-column label="性别" width="80"><template #default="{row}">{{row.gender||'—'}}</template></el-table-column><el-table-column label="状态" width="100"><template #default="{row}"><el-tooltip :disabled="row.status!=='banned'||!row.banReason" :content="row.banReason"><el-tag :type="row.status==='active'?'success':'danger'">{{row.status==='active'?'正常':'已封禁'}}</el-tag></el-tooltip></template></el-table-column><el-table-column label="注册时间" min-width="170"><template #default="{row}">{{adminDate(row.createdAt)}}</template></el-table-column><el-table-column label="最近登录" min-width="170"><template #default="{row}">{{adminDate(row.lastLoginAt)}}</template></el-table-column><el-table-column label="操作" :width="canWrite?180:90" :fixed="mobile?false:'right'"><template #default="{row}"><AdminActions><AdminButton link type="primary" @click="open(row)">{{canWrite?'编辑':'查看'}}</AdminButton><AdminButton v-if="canWrite" link :type="row.status==='active'?'danger':'primary'" :loading="changing===row.id" :disabled="!!changing&&changing!==row.id" @click="changeStatus(row)">{{row.status==='active'?'封禁':'解封'}}</AdminButton></AdminActions></template></el-table-column></AdminTable>
    <AdminPagination v-model:current-page="page" v-model:page-size="pageSize" :total="total" :disabled="loading" @current-change="reload()" @size-change="reload(true)" />
  </el-card>
  <el-drawer v-model="opened" title="用户资料" :size="mobile?'100%':'min(680px,100vw)'" :close-on-click-modal="!canWrite && !saving" :show-close="!saving" :close-on-press-escape="!saving" destroy-on-close>
    <template v-if="detail"><el-descriptions :column="1" border><el-descriptions-item label="用户 ID">{{detail.id}}</el-descriptions-item><el-descriptions-item label="邮箱">{{detail.email}}</el-descriptions-item><el-descriptions-item label="邮箱验证">{{adminDate(detail.emailVerifiedAt)}}</el-descriptions-item><el-descriptions-item label="性别">{{detail.gender||'—'}}</el-descriptions-item><el-descriptions-item label="语言">{{detail.language}}</el-descriptions-item><el-descriptions-item label="时区">{{detail.timezone||'—'}}</el-descriptions-item><el-descriptions-item label="状态"><el-tag :type="detail.status==='active'?'success':'danger'">{{detail.status==='active'?'正常':'已封禁'}}</el-tag></el-descriptions-item><el-descriptions-item v-if="detail.banReason" label="封禁原因">{{detail.banReason}}</el-descriptions-item><el-descriptions-item label="注册时间">{{adminDate(detail.createdAt)}}</el-descriptions-item><el-descriptions-item label="最近登录">{{adminDate(detail.lastLoginAt)}}</el-descriptions-item><el-descriptions-item label="会员状态">{{ detail.membership ? (detail.membership.tier === 'plusx5' ? 'PLUS ×5' : 'PLUS') : detail.trialEndsAt ? 'PLUS 体验' : '普通用户' }}</el-descriptions-item><el-descriptions-item v-if="detail.membership || detail.trialEndsAt" label="有效至">{{ adminDate(detail.membership?.endAt ?? detail.trialEndsAt ?? null) }}</el-descriptions-item><el-descriptions-item v-if="detail.upcomingMembership?.length" label="已排期套餐"><div v-for="term in detail.upcomingMembership" :key="term.startAt">{{ term.tier === 'plusx5' ? 'PLUS ×5' : 'PLUS' }} · {{ adminDate(term.startAt) }} 生效</div></el-descriptions-item></el-descriptions>
    <div v-if="canGrant" class="user-commerce">
      <div>星币余额 <strong>{{ detail.starBalance?.toLocaleString() ?? '—' }}</strong></div>
      <UserCommerceGrant :key="detail.id" :user="detail" :disabled="saving || detail.status!=='active'" @updated="refreshCommerce" />
    </div>
    <el-form ref="formRef" :model="form" :rules="rules" :disabled="saving||!canWrite" label-position="top" class="user-profile-form"><el-form-item label="昵称" prop="nickname"><el-input v-model="form.nickname" maxlength="60" /></el-form-item><el-form-item label="个人签名"><el-input v-model="form.signature" type="textarea" :rows="3" maxlength="200" show-word-limit /></el-form-item></el-form></template>
    <template #footer><AdminButton :disabled="saving" @click="opened=false">关闭</AdminButton><AdminButton v-if="canWrite" type="primary" :loading="saving" @click="save">保存</AdminButton></template>
  </el-drawer>
</template>
<style scoped>.user-email{display:block;color:var(--el-text-color-secondary);font-size:12px;margin-top:6px}.user-profile-form{margin-top:24px}.user-commerce{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-top:20px}</style>
