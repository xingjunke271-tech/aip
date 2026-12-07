<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import type { MembershipBenefits } from '@aip/contracts';
import { adminRequest } from '../../api/admin-api';
import AdminButton from '../../components/admin/AdminButton.vue';

type Routing = { ordinaryModelId: string | null; version: number };
type Channel = { id: string; provider: string; model: string };
const props = defineProps<{ permissions: string[]; refreshKey: number }>();
const canWrite = computed(() => props.permissions.includes('commerce.write'));
const path = '/commerce/membership-benefits';
const benefits = ref<MembershipBenefits>();
const dailyChats = ref<number>();
const routing = ref<Routing>();
const modelId = ref('');
const models = ref<Channel[]>([]);
const loading = ref(false);
const error = ref('');
const saving = ref<'benefits' | 'routing'>();
const validQuota = computed(() => Number.isInteger(dailyChats.value) && dailyChats.value! >= 0 && dailyChats.value! <= 10000);
let sequence = 0;

// 读取统一聊天额度和普通用户固定模型配置。
async function load(interaction: boolean) {
  const request = ++sequence;
  loading.value = true;
  error.value = '';
  try {
    const {data} = await adminRequest<{data:{benefits:MembershipBenefits;routing:Routing;models:Channel[]}}>(path);
    if (request !== sequence) return;
    benefits.value = data.benefits;
    dailyChats.value = data.benefits.dailyChats;
    routing.value = data.routing;
    modelId.value = data.routing?.ordinaryModelId ?? '';
    models.value = data.models;
  } catch (failure) {
    if (request !== sequence) return;
    const message = failure instanceof Error ? failure.message : '加载失败';
    if (interaction) ElMessage.error(message);
    else error.value = message;
  } finally {
    if (request === sequence) loading.value = false;
  }
}

// 保存会员聊天额度，按返回版本更新已保存值。
async function saveBenefits() {
  if (!benefits.value || !validQuota.value || !canWrite.value || saving.value) return;
  saving.value = 'benefits';
  try {
    const {data} = await adminRequest<{data:MembershipBenefits}>(path,{dailyChats:dailyChats.value,version:benefits.value.version});
    benefits.value = data;
    dailyChats.value = data.dailyChats;
    ElMessage.success('会员权益已保存');
  } catch (failure) {
    ElMessage.error(failure instanceof Error ? failure.message : '保存失败');
  } finally { saving.value = undefined; }
}

// 保存普通用户固定使用的模型。
async function saveRouting() {
  if (!routing.value || !canWrite.value || saving.value) return;
  saving.value = 'routing';
  try {
    const {data} = await adminRequest<{data:Routing}>('/commerce/membership-routing',{
      ordinaryModelId:modelId.value || null,version:routing.value.version,
    });
    routing.value = data;
    modelId.value = data.ordinaryModelId ?? '';
    ElMessage.success('普通用户模型已保存');
  } catch (failure) {
    ElMessage.error(failure instanceof Error ? failure.message : '保存失败');
  } finally { saving.value = undefined; }
}

watch(() => props.refreshKey, (_current, previous) => { void load(previous !== undefined); },{immediate:true});
</script>

<template>
  <el-card v-loading="loading" shadow="never">
    <el-alert v-if="error" :title="error" type="error" :closable="false" class="page-alert" />
    <el-form v-if="benefits" label-position="top" :disabled="!canWrite || !!saving || loading" @submit.prevent="saveBenefits">
      <el-form-item label="PLUS 每日聊天额度（条）" required>
        <el-input-number v-model="dailyChats" :min="0" :max="10000" :precision="0" :controls="false" />
      </el-form-item>
      <p class="muted">月卡、季卡和年卡共用。PLUS ×5 为 {{ validQuota ? dailyChats! * 5 : '—' }} 条／日。</p>
      <AdminButton v-if="canWrite" native-type="submit" type="primary" :loading="saving==='benefits'" :disabled="!validQuota || dailyChats===benefits.dailyChats">保存聊天额度</AdminButton>
    </el-form>

    <el-divider v-if="benefits && routing" />
    <el-form v-if="routing" label-position="top" :disabled="!canWrite || !!saving || loading" @submit.prevent="saveRouting">
      <el-form-item label="普通用户固定模型">
        <el-select v-model="modelId" style="max-width:300px">
          <el-option label="固定使用模型配置首项" value="" />
          <el-option v-if="routing.ordinaryModelId && !models.some(model => model.id === routing?.ordinaryModelId)"
            :label="routing.ordinaryModelId+'（当前不可用）'" :value="routing.ordinaryModelId" disabled />
          <el-option v-for="model in models" :key="model.id" :label="model.provider+' · '+model.model" :value="model.id" />
        </el-select>
      </el-form-item>
      <p class="muted">普通用户只调用所选模型。会员及体验期默认优先排队，并按「模型配置」中的顺序自动容灾。</p>
      <AdminButton v-if="canWrite" native-type="submit" type="primary" :loading="saving==='routing'" :disabled="modelId===(routing.ordinaryModelId ?? '')">保存模型</AdminButton>
    </el-form>
  </el-card>
</template>
