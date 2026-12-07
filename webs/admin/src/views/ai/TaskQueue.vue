<script setup lang="ts">
import AdminStatusTag from '../../components/admin/AdminStatusTag.vue';
import AdminPagination from '../../components/admin/AdminPagination.vue';
import AdminActions from '../../components/admin/AdminActions.vue';
import AdminTable from '../../components/admin/AdminTable.vue';
import AdminButton from '../../components/admin/AdminButton.vue';
import AdminSearchBar from '../../components/admin/AdminSearchBar.vue';
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { ModelKind } from './ai-model-adapters';
import { adminRequest, getAppConfig, resourceUrl } from '../../api/admin-api';
import { formatTaskDuration as elapsedText } from '../../utils/duration';
import { modelCategories } from './model-kinds';
type TokenUsage = { inputTokens?: number; outputTokens?: number; totalTokens: number };
type ModelAttempt = { channelId?: string | null; provider?: string; model: string; status: string; code?: string; elapsedMs: number; usage?: TokenUsage | null; upstreamResponse?: unknown; upstreamRequest?: unknown };
const resourceDomain = ref('');
const loadError=ref('');const loading=ref(false);let loadSequence=0;
let detailSequence=0;
type ServerTask={parent_task_id?:string|null;payloadVisible?:boolean;canManage:boolean;prompt?:string|null;hasPhoto?:boolean;priority?:string;id:string;kind:string;status:string;result:{timing?:{receivedAt?:string;modelFinishedAt?:string;lockWaitMs?:number};upstreamRequest?:unknown;upstreamRequests?:{submission?:unknown;result?:unknown};upstreamResponse?:unknown;upstreamResponses?:{submission?:unknown;result?:unknown};audios?:{path:string}[];images?:{path:string}[];videos?:{path:string}[];model?:string|null;expectedModel?:string|null;text?:string;elapsedMs?:number;usage?:TokenUsage|null;retryId?:string;attempts?:ModelAttempt[]}|null;error_code?:string|null;error_message?:string|null;created_at:string;started_at?:string|null;finished_at?:string|null};
// 将列表与详情转换为一致的展示数据，不修改调用方的任务对象。
function taskView(row: ServerTask): Task {
  const attempts = row.result?.attempts ?? [];
  const completed = attempts.filter(item => item.status === 'completed');
  const attemptTokens = attempts.flatMap(attempt => attempt.usage ? [attempt.usage.totalTokens] : []);
  const created = Date.parse(row.created_at);
  const started = row.started_at ? Date.parse(row.started_at) : NaN;
  const finished = row.finished_at ? Date.parse(row.finished_at) : NaN;
  const modelElapsed = attempts.length ? attempts.reduce((total, item) => total + item.elapsedMs, 0) : row.result?.elapsedMs;
  const measured = Number.isFinite(started) && Number.isFinite(finished) && finished >= started ? Math.round(finished - started) : undefined;
  return {
    id: row.id, payloadVisible: row.payloadVisible !== false, canManage:row.canManage,
    retiredTest: row.kind==='chat' || row.kind==='test',
    kind: row.kind === 'image-edit' || row.kind === 'client-photo' ? 'image-edit' : row.kind === 'image' ? 'image' : row.kind==='video'?'video':row.kind==='speech'||row.kind==='client-voice'?'speech':'chat',
    audio:row.result?.audios?.[0]?resourceUrl(row.result.audios[0].path,resourceDomain.value):undefined,
    video:row.result?.videos?.[0]?resourceUrl(row.result.videos[0].path,resourceDomain.value):undefined,
    image: row.hasPhoto ? `/api/admin/v1/ai/tasks/${row.id}/photo` : row.result?.images?.[0] ? resourceUrl(row.result.images[0].path, resourceDomain.value) : undefined,
    source: ({ speech:'语音合成测试','client-voice':'聊天语音',video:'图生视频测试', image: '文生图测试', 'image-edit':'图生图测试', test: '后台测试', persona: '角色设定', 'character-signature': '角色签名', translation: '译文生成', 'character-translation':'角色译文', chat: '对话测试', 'chat-test':'对话测试', 'client-chat':'客户端对话', 'client-photo':'聊天生图', 'chat-opening':'开场白 / 主动消息', 'chat-summary':'聊天摘要' } as Record<string, string>)[row.kind] ?? row.kind,
    model: row.status === 'running' ? row.result?.model ?? '待选定' : row.result?.model ?? attempts.at(-1)?.model ?? row.result?.expectedModel ?? '—',
    status: ({ queued: '排队中', running: '执行中', completed: '已完成', failed: '失败', cancelled: '已取消' } as Record<string, Status>)[row.status] ?? '失败',
    priority: row.priority === 'high' ? '优先' : '普通',
    created: new Date(row.created_at).toLocaleString('zh-CN'),
    totalElapsed: Number.isFinite(created) && Number.isFinite(finished) && finished >= created ? Math.round(finished - created) : undefined,
    queueMs:row.kind==='client-chat' && Number.isFinite(started) ? Math.max(0,started-created) : undefined,
    firstBubbleMs:row.result?.timing?.receivedAt && Number.isFinite(finished) ? Math.max(0,finished-Date.parse(row.result.timing.receivedAt)) : undefined,
    modelFinishedAt:row.result?.timing?.modelFinishedAt,lockWaitMs:row.result?.timing?.lockWaitMs,
    elapsed: modelElapsed ?? measured,
    attempts: attempts.map(item => ({ ...item, usage: item.usage ?? (completed.length === 1 && item === completed[0] ? row.result?.usage : null) })),
    input: '—', output: row.result?.text, tokens: attemptTokens.length ? attemptTokens.reduce((sum,tokens)=>sum+tokens,0) : row.result?.usage?.totalTokens,
    error: row.error_message || undefined, errorCode: row.error_code || undefined,
    retryId: row.result?.retryId, parentTaskId: row.parent_task_id ?? undefined,
  };
}
// 按时间分页读取任务，按当前分类查询。
async function load() {
  const initial=loadSequence===0;const sequence=++loadSequence;loading.value=true;loadError.value='';
  try {
    const query=new URLSearchParams({page:String(currentPage.value),pageSize:String(pageSize.value),keyword:keyword.value,status:({排队中:'queued',执行中:'running',已完成:'completed',失败:'failed',已取消:'cancelled'} as Record<string,string>)[status.value]??''});
    query.set('kind',category.value);
    const [result, config] = await Promise.all([adminRequest<{ data: ServerTask[];pagination:{total:number};summary:Record<string,number> }>('/ai/tasks?'+query), getAppConfig()]);
    if(sequence!==loadSequence)return;resourceDomain.value=config.resourceDomain;
    total.value=result.pagination.total;statusCounts.value=result.summary;const rows=result.data;
    tasks.splice(0, tasks.length, ...rows.map(taskView));
  } catch (e) { if(sequence===loadSequence){const message=e instanceof Error?e.message:'任务加载失败';if(initial)loadError.value=message;else ElMessage.error(message);} }finally{if(sequence===loadSequence)loading.value=false;}
}
onMounted(()=>{void load();window.addEventListener('ai-task-updated',load);});
onUnmounted(()=>{detailSequence++;loadSequence++;loading.value=false;window.removeEventListener('ai-task-updated',load);});
type Status = '排队中' | '执行中' | '已完成' | '失败' | '已取消';
type Task = { canManage: boolean; retiredTest:boolean; payloadVisible: boolean; attempts?:ModelAttempt[]; id: string; kind: ModelKind; source: string; model: string; status: Status; priority: string; created: string; elapsed?: number; totalElapsed?: number; queueMs?:number; firstBubbleMs?:number; modelFinishedAt?:string; lockWaitMs?:number; input: string; outputMessage?: string; output?: string; audio?:string; video?:string; image?: string; tokens?: number; error?: string; errorCode?: string; retryId?: string; parentTaskId?: string };

const emit = defineEmits<{ audit: [action: string, target: string]; overlay: [open: boolean] }>();
const route=useRoute();
const router=useRouter();
const category=computed({
  // 未指定分类时展示对话任务，刷新后恢复 URL 中的分类页签。
  get:()=>modelCategories.find(item=>item.id===route.query.kind)?.id??'chat',
  // 主动切换分类时更新地址。
  set(value:ModelKind){
    void router.push({name:'tasks',query:{...route.query,kind:value}});
  },
});
const keyword = ref(''); const status = ref(''); const currentPage = ref(1);const pageSize=ref(20);
const tasks = reactive<Task[]>([]);
const total=ref(0);const statusCounts=ref<Record<string,number>>({});
const summary = computed(() => [{name:'排队中',key:'queued'},{name:'执行中',key:'running'},{name:'失败',key:'failed'},{name:'已完成',key:'completed'}].map(item=>({name:item.name,count:statusCounts.value[item.key]??0})));
const detail = ref<Task | null>(null); const detailOpen = ref(false);
// 只有末次调用的错误码与任务一致时，才把任务失败原因归到该次调用。
const failureAttempt = computed(() => {
  const task = detail.value;
  if (task?.status !== '失败') return;
  const attempt = task.attempts?.at(-1);
  if (attempt && attempt.status !== 'completed' && attempt.code === task.errorCode) return attempt;
});

watch([category,keyword,status,pageSize,currentPage],(value,old)=>{if(value.slice(0,4).some((item,index)=>item!==old[index])&&currentPage.value!==1){currentPage.value=1;return;}void load();});
watch(detailOpen, open => {
  if (!open) detailSequence++;
  emit('overlay', open);
});
// 将任务状态映射为统一的视觉标记。
function statusType(value: Status) { return value === '已完成' ? 'success' : value === '失败' ? 'danger' : value === '执行中' ? 'primary' : 'info'; }
// 展示已适配厂商名称，兼容旧记录缺少厂商字段的情况。
function attemptModel(attempt: ModelAttempt) {
  const provider = attempt.provider ?? (attempt.model.startsWith('deepseek-') ? 'deepseek' : attempt.model.startsWith('gpt-') ? 'openai' : '');
  const name = ({ frwi: 'FRWI', openai: 'OpenAI', deepseek: 'DeepSeek' } as Record<string, string>)[provider];
  return name ? `${name} · ${attempt.model}` : attempt.model;
}
// 将模型调用错误转换为失败标签悬浮提示中的原因和建议。
function attemptFailure(code?: string) {
  const reasons: Record<string, { title: string; hint: string }> = {
    AI_QUOTA_EXHAUSTED: { title: '余额或用量额度不足', hint: '请检查该供应商账户余额及项目用量上限。' },
    AI_AUTH_FAILED: { title: '密钥验证失败', hint: '请检查当前模型配置的 API Key。' },
    AI_MODEL_FORBIDDEN: { title: '没有模型调用权限', hint: '请检查该 Key 的模型访问权限。' },
    AI_MODEL_NOT_FOUND: { title: '模型不可用', hint: '请检查模型标识是否仍受供应商支持。' },
    AI_RATE_LIMITED: { title: '请求过于频繁', hint: '供应商触发限流，请稍后再试。' },
    AI_TIMEOUT: { title: '请求超时', hint: '未在限定时间内取得完整回复。' },
    AI_CONNECTION_FAILED: { title: '连接失败', hint: '请检查网络、代理或供应商服务状态。' },
    AI_UPSTREAM_FAILED: { title: '供应商服务异常', hint: '供应商暂时未能完成请求。' },
    AI_RESPONSE_INCOMPLETE: { title: '回复未完成', hint: '本次返回内容不完整。' },
    AI_CHAT_OUTPUT_INVALID: { title: '回复格式错误', hint: '请查看供应商响应是否符合聊天回复格式。' },
    AI_EMPTY_RESPONSE: { title: '未收到回复', hint: '供应商未返回可用正文。' },
    AI_CONTENT_REFUSED: { title: '内容未获通过', hint: '请调整输入内容后再试。' },
    AI_SECRET_UNAVAILABLE: { title: '模型密钥不可用', hint: '请检查服务端加密配置或重新配置该模型 Key。' },
    AI_NOT_CONFIGURED: { title: '尚未配置密钥', hint: '请为当前模型配置独立 API Key。' },
    AI_CANCELLED: { title: '调用已取消', hint: '本次模型调用已停止。' },
  };
  return code && reasons[code] ? reasons[code]! : { title: '模型调用失败', hint: '请根据错误码检查供应商响应或服务日志。' };
}
// 优先显示实际请求，媒体任务缺少快照时显示已保存的输入并注明来源。
function upstreamInput(row: ServerTask): string {
  const requests = row.result?.attempts?.filter(attempt => attempt.upstreamRequest !== undefined) ?? [];
  if (requests.length) return JSON.stringify(requests.length === 1 ? requests[0]!.upstreamRequest : requests.map(attempt => ({provider:attempt.provider,model:attempt.model,request:attempt.upstreamRequest})), null, 2);
  const mediaRequests=row.result?.upstreamRequests;
  if (mediaRequests?.submission !== undefined || mediaRequests?.result !== undefined) return JSON.stringify(mediaRequests, null, 2);
  if (row.result?.upstreamRequest !== undefined) return JSON.stringify(row.result.upstreamRequest, null, 2);
  if (row.prompt) {
    const label = row.kind === 'speech' ? '合成文本' : '生成提示词';
    return `未保存供应商请求快照。已保存的${label}：\n${row.prompt}`;
  }
  return '暂无 AI 接口请求记录';
}
// 展示供应商真实响应；历史任务缺少快照时明确说明，不替代为内部结果。
function upstreamOutput(row: ServerTask): string {
  const responses = row.result?.attempts?.filter(attempt => attempt.upstreamResponse !== undefined) ?? [];
  if (responses.length) return JSON.stringify(responses.length === 1 ? responses[0]!.upstreamResponse : responses.map(attempt => ({ provider:attempt.provider,model:attempt.model,response:attempt.upstreamResponse })), null, 2);
  const mediaResponses=row.result?.upstreamResponses;
  if (mediaResponses?.submission !== undefined || mediaResponses?.result !== undefined) return JSON.stringify(mediaResponses, null, 2);
  if (row.result?.upstreamResponse !== undefined) return JSON.stringify(row.result.upstreamResponse, null, 2);
  return '暂无 AI 接口响应记录';
}
// 读取独立的任务详情快照，不回写列表的处理进度或错误描述。
async function open(task: Task) {
  const sequence=++detailSequence;
  try {
    const row = (await adminRequest<{ data: ServerTask }>(`/ai/tasks/${task.id}`)).data;
    if(sequence!==detailSequence)return;
    detail.value = {
      ...taskView(row),
      input: upstreamInput(row),
      outputMessage: upstreamOutput(row),
    };
    detailOpen.value = true;
  } catch (e) { if(sequence===detailSequence)ElMessage.error(e instanceof Error ? e.message : '加载失败'); }
}
// 失败任务确认后创建关联的新排队任务，防止重复提交。
async function retry(task: Task) {
  if (!task.canManage || task.kind !== 'chat' || task.retiredTest || task.status !== '失败' || task.retryId) return;
  try { await ElMessageBox.confirm(`将 ${task.id} 重新加入队列？`, '重新入队', { confirmButtonText: '确认', cancelButtonText: '取消' }); } catch { return; }
  if (task.retryId) return;
  try{const response=await adminRequest<{data:{id:string}}>(`/ai/tasks/${task.id}/requeue`,{});task.retryId=response.data.id;await load();ElMessage.success('已重新入队');}catch(e){ElMessage.error(e instanceof Error?e.message:'重新入队失败');}
}
// 请求取消真实任务，已结束任务不可重复取消。
async function cancel(task: Task) {
  if (!task.canManage || !['排队中','执行中'].includes(task.status)) return;
  try { await ElMessageBox.confirm(`确认取消 ${task.id}？`, '取消任务', { confirmButtonText: '取消任务', cancelButtonText: '返回' }); } catch { return; }
  try{await adminRequest(`/ai/tasks/${task.id}/cancel`,{});await load();ElMessage.success('任务已取消');}catch(e){ElMessage.error(e instanceof Error?e.message:'取消失败');}
}
// 重置统一搜索栏的筛选并读取最新任务。
async function resetFilters(){keyword.value='';status.value='';currentPage.value=1;await load();}
// 重新读取服务端任务列表，不轮询供应商。
async function refresh() { await load(); }
</script>
<template>
  <section class="task-queue">
    <el-tabs v-model="category">

      <el-tab-pane v-for="item in modelCategories" :key="item.id" :name="item.id" :label="item.taskLabel" />
    </el-tabs>
    <div class="queue-summary"><button v-for="item in summary" :key="item.name" :class="{active:status === item.name}" @click="status = status === item.name ? '' : item.name"><span>{{ item.name }}</span><strong>{{ item.count }}</strong></button></div>
    <el-card shadow="never"><el-alert v-if="loadError" :title="loadError" type="error" :closable="false" class="queue-load-error" /><AdminSearchBar :loading="loading" refreshable @search="refresh" @reset="resetFilters" @refresh="refresh"><el-form-item label="关键词"><el-input v-model="keyword" placeholder="任务编号、来源或模型" maxlength="100" clearable /></el-form-item><el-form-item label="状态"><el-select v-model="status" placeholder="全部状态" clearable><el-option v-for="value in ['排队中','执行中','已完成','失败','已取消']" :key="value" :label="value" :value="value" /></el-select></el-form-item></AdminSearchBar>
      <AdminTable :loading="loading" :data="tasks" row-key="id" empty-text="暂无任务">
        <el-table-column label="任务" min-width="200"><template #default="{row}"><strong>{{row.id}}</strong><small class="queue-muted">{{row.priority}} · {{row.created}}</small></template></el-table-column>
        <el-table-column prop="source" label="任务来源" min-width="130" />
        <el-table-column prop="model" label="模型通道" min-width="140" />
        <el-table-column label="状态" width="110"><template #default="{row}"><AdminStatusTag :label="row.status" :type="statusType(row.status)" :error="row.status === '失败' ? row.error ?? row.errorCode : undefined" /></template></el-table-column>
        <el-table-column label="Token" width="90"><template #default="{row}">{{row.tokens ?? '—'}}</template></el-table-column>
        <el-table-column label="执行耗时" width="100"><template #default="{row}">{{row.status === '执行中' ? '执行中' : elapsedText(row.elapsed)}}</template></el-table-column>
        <el-table-column label="操作" min-width="160">
          <template #default="{row}">
            <AdminActions>
              <AdminButton link type="primary" @click="open(row)">详情</AdminButton>
              <AdminButton v-if="row.canManage && row.kind === 'chat' && !row.retiredTest && row.status === '失败'" link type="primary" :disabled="!!row.retryId" @click="retry(row)">{{row.retryId ? '已重新入队' : '重新入队'}}</AdminButton>
              <AdminButton v-if="row.canManage && ['排队中','执行中'].includes(row.status)" link type="danger" @click="cancel(row)">取消</AdminButton>
            </AdminActions>
          </template>
        </el-table-column>
      </AdminTable>
      <AdminPagination v-model:current-page="currentPage" v-model:page-size="pageSize" variant="table" :total="total" layout="total, prev, pager, next" />
    </el-card>
    <el-drawer v-model="detailOpen" title="任务详情" size="min(720px, 100vw)" class="ai-task-editor">
      <template v-if="detail">
        <el-descriptions :column="1" border>
          <el-descriptions-item label="任务编号">{{ detail.id }}</el-descriptions-item>
          <el-descriptions-item label="状态"><AdminStatusTag :label="detail.status" :type="statusType(detail.status)" /></el-descriptions-item>
          <el-descriptions-item label="任务来源">{{ detail.source }}</el-descriptions-item>
          <el-descriptions-item label="模型通道">{{ detail.model }}</el-descriptions-item>
          <el-descriptions-item label="优先级">{{ detail.priority }}</el-descriptions-item>
          <el-descriptions-item label="创建时间">{{ detail.created }}</el-descriptions-item>
          <el-descriptions-item v-if="detail.kind !== 'chat'" label="消耗积分">—</el-descriptions-item>
          <el-descriptions-item v-if="detail.queueMs!=null" label="任务排队">{{ elapsedText(detail.queueMs) }}</el-descriptions-item>
          <el-descriptions-item v-if="detail.modelFinishedAt" label="模型完成时间">{{ new Date(detail.modelFinishedAt).toLocaleTimeString() }}</el-descriptions-item>
          <el-descriptions-item v-if="detail.firstBubbleMs!=null" label="首条消息至首气泡计划可见">{{ elapsedText(detail.firstBubbleMs) }}</el-descriptions-item>
          <el-descriptions-item v-if="detail.lockWaitMs!=null" label="回复保存等锁">{{ elapsedText(detail.lockWaitMs) }}</el-descriptions-item>
          <el-descriptions-item label="任务总耗时">{{ detail.status === '执行中' ? '执行中' : elapsedText(detail.totalElapsed) }}</el-descriptions-item>
          <el-descriptions-item v-if="detail.parentTaskId" label="原任务">{{ detail.parentTaskId }}</el-descriptions-item>
          <el-descriptions-item v-if="detail.retryId" label="新任务">{{ detail.retryId }}</el-descriptions-item>
        </el-descriptions>
        <details v-if="detail.payloadVisible" :key="'input-'+detail.id" class="message-payload"><summary>输入消息</summary><pre>{{ detail.input }}</pre></details>
        <section v-if="detail.attempts?.length || detail.status === '失败' || detail.status === '执行中'" class="model-execution">
          <div class="execution-heading">
            <h3>模型执行</h3>
            <span v-if="detail.attempts?.length">{{ detail.attempts.length }} 次尝试</span>
          </div>
          <div v-if="detail.status === '执行中'" class="execution-attempt">
            <div class="attempt-heading">
              <span>当前模型</span><strong>{{ detail.model }}</strong>
            </div>
          </div>
          <ol v-if="detail.attempts?.length" class="execution-list">
            <li v-for="(attempt, index) in detail.attempts" :key="index" class="execution-attempt">
              <div class="attempt-heading">
                <span class="attempt-number">{{ index + 1 }}</span><strong>{{ attemptModel(attempt) }}</strong>
                <AdminStatusTag size="small" :label="attempt.status === 'completed' ? '成功' : '失败'" :type="attempt.status === 'completed' ? 'success' : 'danger'" :error="attempt.status !== 'completed' ? attemptFailure(attempt.code).hint : undefined" />
                <span class="attempt-duration">{{ elapsedText(attempt.elapsedMs) }}</span>
              </div>
              <p v-if="attempt.channelId" class="attempt-channel">通道 <code>{{ attempt.channelId }}</code></p>
              <p v-if="attempt.status !== 'completed'" class="execution-error">
                <span>{{ (attempt === failureAttempt ? detail.error : undefined) ?? attemptFailure(attempt.code).title }}</span>
                <code v-if="attempt.code">{{ attempt.code }}</code>
              </p>
              <div v-if="detail.kind === 'chat'" class="attempt-usage">
                <span class="usage-title">消耗 Token</span>
                <span>输入 <strong>{{ attempt.usage?.inputTokens?.toLocaleString('zh-CN') ?? '—' }}</strong></span>
                <span>输出 <strong>{{ attempt.usage?.outputTokens?.toLocaleString('zh-CN') ?? '—' }}</strong></span>
                <span>合计 <strong>{{ attempt.usage?.totalTokens?.toLocaleString('zh-CN') ?? '—' }}</strong></span>
              </div>
            </li>
          </ol>
          <p v-if="detail.status === '失败' && !failureAttempt" class="execution-error">
            <strong>任务失败原因</strong><span>{{ detail.error ?? '未记录失败说明' }}</span>
            <code v-if="detail.errorCode">{{ detail.errorCode }}</code>
          </p>
        </section>
        <details v-if="detail.payloadVisible" :key="'output-'+detail.id" class="message-payload"><summary>输出消息</summary><pre>{{ detail.outputMessage }}</pre></details>
        <template v-if="detail.kind === 'chat' && detail.output"><h3 class="detail-subheading">生成回复</h3><p class="detail-text">{{ detail.output }}</p></template>
        <audio v-if="detail.audio" :src="detail.audio" controls preload="metadata" class="task-audio" />
        <video v-if="detail.video" :src="detail.video" controls preload="metadata" class="detail-video" />
        <el-image v-if="detail.image" :src="detail.image" :preview-src-list="[detail.image]" fit="contain" alt="生成图片" preview-teleported class="detail-image" />
      </template>
      <template #footer>
        <AdminButton @click="detailOpen=false">关闭</AdminButton>
        <AdminButton v-if="detail?.canManage && detail.kind === 'chat' && !detail.retiredTest && detail.status === '失败'" type="primary" :disabled="!!detail.retryId" @click="retry(detail)">{{ detail.retryId ? '已重新入队' : '重新入队' }}</AdminButton>
      </template>
    </el-drawer>
  </section>
</template>
<style scoped>
.queue-load-error{margin-bottom:20px}
.message-payload{margin-top:24px;border:1px solid #e7ebf2;border-radius:8px;min-width:0}.message-payload>summary{display:flex;align-items:center;gap:10px;cursor:pointer;padding:14px 16px;font-size:14px;font-weight:600;color:#34435c;list-style:none}.message-payload>summary::-webkit-details-marker{display:none}.message-payload>summary::before{content:'+';display:grid;place-items:center;width:18px;height:18px;border:1px solid #dce2ed;border-radius:4px;font:16px/1 ui-monospace,monospace;color:#76849a;flex-shrink:0}.message-payload[open]>summary::before{content:'−'}.message-payload>summary:focus-visible{outline:2px solid #4263eb;outline-offset:2px;border-radius:8px}.message-payload>pre{margin:0;padding:14px 16px;border-top:1px solid #edf0f5;max-height:360px;overflow:auto;background:#f8faff;white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.8 ui-monospace,SFMono-Regular,Consolas,monospace;color:#66758e}

.queue-summary{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:4px 0 20px}.queue-summary button{display:flex;align-items:center;justify-content:space-between;padding:18px 20px;background:white;border:1px solid #e9edf4;border-radius:10px;color:#7b89a0}.queue-summary button.active{border-color:#4263eb;background:#f1f4ff}.queue-summary strong{font-size:24px;color:#354661;font-weight:600}.queue-muted{display:block;font-size:11px;color:#97a2b5;margin-top:5px}.detail-subheading{font-size:14px;margin:28px 0 16px}.detail-text{font-size:13px;line-height:1.9;color:#66758e;white-space:pre-wrap}.detail-image{width:min(100%,240px);height:260px;border-radius:8px;display:block;margin:16px 0}
@media(max-width:767px){.queue-summary{gap:8px}.queue-summary button{flex-direction:column;gap:8px;padding:12px 5px;font-size:11px}.queue-summary strong{font-size:20px}}
.model-execution{margin-top:28px}.execution-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}.execution-heading h3{font-size:14px;margin:0}.execution-heading>span{font-size:12px;color:#909bad}.execution-list{padding:0;margin:0;list-style:none;display:grid;gap:12px}.execution-attempt{border:1px solid #e7ebf2;border-radius:10px;padding:16px;min-width:0}.attempt-heading{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.attempt-heading>strong{font-size:13px;font-weight:600;color:#34435c;overflow-wrap:anywhere}.attempt-number{display:grid;place-items:center;width:22px;height:22px;border-radius:50%;background:#f1f4fa;color:#8592a7;font-size:11px;flex-shrink:0}.attempt-duration{margin-left:auto;color:#7a879b;font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap}@media(max-width:767px){.execution-attempt{padding:14px 12px}.attempt-heading{gap:8px}.attempt-duration{margin-left:32px;width:100%}}
.attempt-usage{display:flex;align-items:center;gap:18px;flex-wrap:wrap;margin:14px 0 0 32px;padding-top:12px;border-top:1px solid #edf0f5;font-size:12px;color:#8793a6}.attempt-usage .usage-title{margin-right:auto}.attempt-usage strong{margin-left:5px;font-weight:500;color:#41516b;font-variant-numeric:tabular-nums}@media(max-width:767px){.attempt-usage{margin-left:0;gap:10px 16px}.attempt-usage .usage-title{width:100%}}
.execution-error{display:grid;gap:4px;margin:12px 0 0;padding:10px 12px;border-radius:6px;background:var(--el-color-danger-light-9);color:var(--el-color-danger-dark-2);font-size:13px;overflow-wrap:anywhere;white-space:pre-wrap}
.execution-error code{font-size:12px}
.attempt-channel{margin:6px 0 0;font-size:12px;color:var(--el-text-color-secondary);overflow-wrap:anywhere}

.detail-video{width:100%;max-height:400px;object-fit:contain;margin-top:16px}
.task-audio{width:100%;min-width:0;margin-top:12px}
</style>
