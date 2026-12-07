<script setup lang="ts">
import AdminButton from '../../components/admin/AdminButton.vue';
import { computed, onUnmounted, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { MagicStick } from '@element-plus/icons-vue';
import { generateAITask } from '../../api/ai-api';
const props = defineProps<{
  character?: { name:string; gender:'男'|'女'; age:number; occupation:string; countryRegion:string|null };
  description?: string;
  current: string;
}>();
const emit = defineEmits<{ apply: [value: string]; submitted: [id: string, brief: string]; finished: [id: string, status: '已完成' | '失败' | '已取消', text?: string] }>();
const open = ref(false); const brief = ref(''); const result = ref(''); const busy = ref(false); const error = ref('');
const isSignature = computed(() => props.description !== undefined);
const label = computed(() => isSignature.value ? '角色签名' : '角色设定');
let controller: AbortController | undefined;
// 打开生成弹窗，签名生成需要已有角色设定。
function show() {
  if (isSignature.value && !props.description?.trim()) { ElMessage.warning('请先填写角色设定'); return; }
  brief.value = ''; result.value = ''; error.value = ''; open.value = true;
}
// 生成角色设定或签名，保留可编辑结果。
async function generate() {
  if (busy.value) return;
  const input = brief.value;
  error.value = ''; busy.value = true; const id = crypto.randomUUID(); const current = new AbortController(); controller = current; emit('submitted', id, input);
  try {
    const task = isSignature.value
      ? { id, kind:'character-signature', description:props.description }
      : { id, kind:'persona', brief:input, character:props.character };
    const data = await generateAITask(task, current.signal);
    if (!current.signal.aborted) { result.value = isSignature.value ? data.text.trim() : data.text; emit('finished', id, '已完成', data.text); }
  }
  catch (e) { if (!current.signal.aborted) { ElMessage.error(e instanceof Error ? e.message : '生成失败'); emit('finished', id, '失败'); } }
  finally { if (controller === current) busy.value = false; }
}
// 确认后将生成结果应用到角色草稿，仍需单独保存和发布。
async function apply() {
  const value = isSignature.value ? result.value.trim() : result.value;
  if (!value.trim()) { error.value = label.value+'不能为空'; return; }
  if (props.current.trim()) { try { await ElMessageBox.confirm(`将生成结果替换到当前${label.value}？`, '应用'+label.value, { confirmButtonText: isSignature.value ? '替换签名' : '替换设定', cancelButtonText: '取消' }); } catch { return; } }
  emit('apply', value); open.value = false;
}
// 关闭编辑面板，仅停止当前页面等待，后台任务仍可在任务列表查看。
function close() { controller?.abort(); busy.value = false; open.value = false; }
onUnmounted(() => controller?.abort());
</script>
<template>
  <AdminButton link type="primary" :icon="MagicStick" @click="show">AI 生成</AdminButton>
  <el-dialog v-model="open" :title="'AI 生成'+label" width="min(720px, 96vw)" append-to-body :close-on-click-modal="false" @close="close">
    <el-form label-position="top">
      <el-form-item v-if="!isSignature" label="简单描述（选填）"><el-input v-model="brief" :disabled="busy" type="textarea" :rows="3" maxlength="2000" show-word-limit placeholder="可留空直接生成，也可填写希望的背景、性格或表达习惯" /></el-form-item>
      <AdminButton :loading="busy" :disabled="busy" @click="generate">{{result ? '重新生成' : isSignature ? '生成签名' : '生成完整设定'}}</AdminButton>
      <el-form-item v-if="result" label="生成结果（可编辑）" class="setting-result"><el-input v-model="result" type="textarea" :rows="isSignature ? 3 : 12" :maxlength="isSignature ? 200 : 16000" show-word-limit /></el-form-item>
    </el-form>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <template #footer><AdminButton @click="close">关闭</AdminButton><AdminButton v-if="result && !busy" type="primary" @click="apply">应用到{{label}}</AdminButton></template>
  </el-dialog>
</template>
<style scoped>.setting-result{margin-top:22px}</style>
