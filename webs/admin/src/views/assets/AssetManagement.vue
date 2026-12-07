<script setup lang="ts">
import { computed, onUnmounted, reactive, ref, watch } from 'vue';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import type { ManagedAssetItem } from '@aip/contracts';
import { adminRequest } from '../../api/admin-api';
import AdminActions from '../../components/admin/AdminActions.vue';
import AdminButton from '../../components/admin/AdminButton.vue';
import AdminTable from '../../components/admin/AdminTable.vue';
import AdminToolbar from '../../components/admin/AdminToolbar.vue';

const props = defineProps<{ permissions: string[]; refreshKey: number; mobile: boolean }>();
const canWrite = computed(() => props.permissions.includes('asset.write'));
const rows = ref<ManagedAssetItem[]>([]);
const loading = ref(false);
const error = ref('');
const opened = ref(false);
const saving = ref(false);
const formRef = ref<FormInstance>();
const editing = ref<ManagedAssetItem | null>(null);
const isTicket = computed(() => editing.value?.kind === 'ticket');
const form = reactive({ id: '', name: '', icon: '', price: 20, growth: 2, sortOrder: 0, enabled: true });
const rules: FormRules<typeof form> = {
  id: [{ required: true, pattern: /^[a-z]{1,30}$/, message: '请输入 1–30 个小写英文字母', trigger: 'blur' }],
  name: [{ required: true, whitespace: true, message: '请输入名称', trigger: 'blur' }],
  icon: [{ required: true, whitespace: true, message: '请输入图标', trigger: 'blur' }],
  price: [{ required: true, type: 'integer', min: 1, max: 100000, message: '请输入 1–100000 的整数', trigger: 'change' }],
  growth: [{ required: true, type: 'integer', min: 1, max: 100, message: '请输入 1–100 的整数', trigger: 'change' }],
  sortOrder: [{ required: true, type: 'integer', min: 0, max: 100000, message: '请输入 0–100000 的整数', trigger: 'change' }],
};
let sequence = 0;

// 读取目录，首次加载失败在表格上方提示。
async function load() {
  const request = ++sequence;
  loading.value = true;
  error.value = '';
  try {
    const result = await adminRequest<{ data: ManagedAssetItem[] }>('/assets/catalog');
    if (request === sequence) rows.value = result.data;
  } catch (cause) {
    if (request !== sequence) return;
    const message = cause instanceof Error ? cause.message : '道具列表加载失败';
    if (request === 1) error.value = message;
    else ElMessage.error(message);
  } finally {
    if (request === sequence) loading.value = false;
  }
}

// 以当前版本打开道具编辑，空参数用于新增礼物。
function edit(item?: ManagedAssetItem) {
  editing.value = item ?? null;
  const { id, name, icon, price, growth, sortOrder, enabled } = item
    ?? { id: '', name: '', icon: '', price: 20, growth: 2, sortOrder: 0, enabled: true };
  Object.assign(form, { id, name, icon, price, growth, sortOrder, enabled });
  opened.value = true;
}

// 保存目录变更，版本冲突时保留表单并提示刷新。
async function save() {
  if (saving.value || !canWrite.value || !formRef.value) return;
  saving.value = true;
  try {
    if (!await formRef.value.validate().catch(() => false)) return;
    const version = editing.value?.version;
    await adminRequest('/assets/catalog', { ...form, ...(version === undefined ? {} : { version }) });
    opened.value = false;
    ElMessage.success('道具已保存');
    await load();
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : '道具保存失败');
  } finally {
    saving.value = false;
  }
}

watch(() => props.refreshKey, () => void load(), { immediate: true });
onUnmounted(() => { sequence++; });
</script>

<template>
  <el-card shadow="never">
    <el-alert v-if="error" :title="error" type="error" :closable="false" class="page-alert" />
    <AdminToolbar>
      <AdminButton v-if="canWrite" type="primary" @click="edit()">新增礼物</AdminButton>
    </AdminToolbar>
    <AdminTable :data="rows" :loading="loading" empty-text="暂无道具">
      <el-table-column label="道具" min-width="170">
        <template #default="{ row }"><span class="asset-icon">{{ row.icon }}</span>{{ row.name }}</template>
      </el-table-column>
      <el-table-column prop="id" label="标识" min-width="120" />
      <el-table-column label="类型" width="95">
        <template #default="{ row }">{{ row.kind === 'gift' ? '礼物' : '心动券' }}</template>
      </el-table-column>
      <el-table-column label="单价" min-width="120">
        <template #default="{ row }">{{ row.price }} 星币</template>
      </el-table-column>
      <el-table-column label="赠送好感度" width="120">
        <template #default="{ row }">{{ row.kind === 'gift' ? '+' + row.growth + ' 点' : '—' }}</template>
      </el-table-column>
      <el-table-column prop="sortOrder" label="排序" width="75" />
      <el-table-column label="状态" width="92">
        <template #default="{ row }"><el-tag :type="row.enabled ? 'success' : 'info'">{{ row.enabled ? '启用' : '停用' }}</el-tag></template>
      </el-table-column>
      <el-table-column v-if="canWrite" label="操作" width="82" :fixed="mobile ? false : 'right'">
        <template #default="{ row }"><AdminActions><AdminButton type="primary" link @click="edit(row)">编辑</AdminButton></AdminActions></template>
      </el-table-column>
    </AdminTable>
  </el-card>
  <el-drawer v-model="opened" :title="editing ? '编辑道具' : '新增礼物'" :size="mobile ? '100%' : '480px'"
    :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving" destroy-on-close>
    <el-form ref="formRef" :model="form" :rules="rules" :disabled="saving" label-position="top">
      <el-form-item label="道具标识" :prop="editing ? undefined : 'id'">
        <el-input v-model="form.id" :disabled="!!editing" maxlength="30" placeholder="例如 postcard" />
      </el-form-item>
      <el-form-item label="名称" prop="name"><el-input v-model="form.name" :disabled="isTicket" maxlength="60" /></el-form-item>
      <el-form-item v-if="!isTicket" label="图标" prop="icon">
        <el-input v-model="form.icon" maxlength="16" placeholder="例如 🎁" />
      </el-form-item>
      <el-form-item label="单价（星币）" prop="price">
        <el-input-number v-model="form.price" :min="1" :max="100000" :precision="0" />
      </el-form-item>
      <el-form-item v-if="!isTicket" label="赠送好感度（点）" prop="growth">
        <el-input-number v-model="form.growth" :min="1" :max="100" :precision="0" />
      </el-form-item>
      <el-form-item label="排序" prop="sortOrder">
        <el-input-number v-model="form.sortOrder" :min="0" :max="100000" :precision="0" />
      </el-form-item>
      <el-form-item label="启用">
        <el-switch v-model="form.enabled" />
        <div class="asset-status-help">{{ isTicket ? '停用后暂停购买，已持有的心动券仍可用。' : '停用后暂停购买和赠送，已持有的礼物保留。' }}</div>
      </el-form-item>
    </el-form>
    <template #footer>
      <AdminButton :disabled="saving" @click="opened = false">取消</AdminButton>
      <AdminButton type="primary" :loading="saving" @click="save">保存</AdminButton>
    </template>
  </el-drawer>
</template>

<style scoped>
.asset-icon { margin-inline-end: 8px; }
.asset-status-help { flex-basis: 100%; color: var(--el-text-color-secondary); font-size: 12px; }
</style>
