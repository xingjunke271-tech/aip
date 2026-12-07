<script setup lang="ts">
import AdminToolbar from '../../components/admin/AdminToolbar.vue';
import AdminActions from '../../components/admin/AdminActions.vue';
import AdminTable from '../../components/admin/AdminTable.vue';
import AdminButton from '../../components/admin/AdminButton.vue';
import type { MediaGenerationEstimate } from '@aip/contracts';
import { imageGenerationPercent } from '@aip/contracts/image-progress';
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, toRaw, watch } from 'vue';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import { Plus, Rank, Refresh } from '@element-plus/icons-vue';
import { modelCategories } from './model-kinds';
import { modelAdapters, isModelConfigured, type ModelKind } from './ai-model-adapters';
import { adminRequest, getAppConfig, resourceUrl } from '../../api/admin-api';
import { generateAITask } from '../../api/ai-api';
import { formatDurationSeconds } from '../../utils/duration';
import { useModelKindRoute } from './useModelKindRoute';
import AdminMediaUpload, { type MediaFile } from '../../components/AdminMediaUpload.vue';

type Kind = ModelKind;
type Model = { priorityOnly?:boolean; id: string; provider: string; keyHint?:string;credentialVersion?:number;pendingKey?:boolean; model: string; endpoint: string; credential: string; enabled: boolean; ready: boolean; balance: string };
type Config = { concurrency: number; capacity: number; extraConcurrency: number; priorityCapacity: number; models: Model[] };
type Runtime = { current: string | null; paused: boolean; switchedAt: number | null; resetAt: number | null; reason: string; executions: Record<string, number>; errors: Record<string, number> };
const emit = defineEmits<{ tasks: []; audit: [action: string, target: string]; overlay: [open: boolean] }>();
const categories = modelCategories.map(category => ({ id: category.id, title: category.modelLabel, heading: category.heading }));
const selected=useModelKindRoute();
// 判断是否使用独立媒体配置与队列，隔离图片和视频任务。
function isMediaKind(kind:Kind):kind is 'image'|'image-edit'|'video'|'speech' {return kind!=='chat';}
// 返回当前媒体类型的配置入口。
function imageEndpoint(kind:'image'|'image-edit'|'video'|'speech'){return kind==='speech'?'/ai/speech':kind==='video'?'/ai/videos':kind==='image'?'/ai/images':'/ai/image-edits';}
// 为未接入的类型创建空配置，实际对话配置由服务端读取。
function initial(kind: Kind): Config {
  return {concurrency:2,capacity:50,extraConcurrency:isMediaKind(kind)?5:0,priorityCapacity:20,models:[]};
}
const drafts = reactive<Record<Kind, Config>>({ video: initial('video'), image: initial('image'), 'image-edit':initial('image-edit'), chat: initial('chat'), speech: initial('speech') });
const published = reactive<Record<Kind, Config>>(structuredClone(toRaw(drafts)));
const runtime = reactive<Record<Kind, Runtime>>(Object.fromEntries(categories.map(({ id }) => [id, { current: `${id}-0`, paused: false, switchedAt: null, resetAt: null, reason: '默认主模型', executions: {}, errors: {} }])) as Record<Kind, Runtime>);
const draft = computed(() => drafts[selected.value]);
const active = computed(() => published[selected.value]);
const state = computed(() => runtime[selected.value]);
const title = computed(() => categories.find((c) => c.id === selected.value)!.heading);
const currentName = computed(() => {const model=active.value.models.find(m=>m.id===state.value.current);return model?`${adapterName(model.provider)} · ${model.model}`:'暂无可用模型';});
const dirty = computed(() => JSON.stringify(draft.value) !== JSON.stringify(active.value));
const formRef = ref<FormInstance>();
const modelFormRef = ref<FormInstance>();
const editOpen = ref(false);
const editId = ref<string | null>(null);
const editKind = ref<Kind>('video');
const modelDraft = ref<Model>({ id: '', provider: '', model: '', endpoint: '', credential: '', enabled: false, ready: false, balance: '余额查询未接入' });
const availableAdapters = computed(() => modelAdapters.filter(item => item.kinds.includes(editKind.value)));
const editingAdapter = computed(() => availableAdapters.value.find(item => item.id === modelDraft.value.provider));
// 更换适配器时清空旧模型和连接，避免带入其他供应商参数。
function changeAdapter() { modelDraft.value.keyHint='';modelDraft.value.credentialVersion=0;modelDraft.value.ready=false;keyValue.value='';pendingKeys.delete(modelDraft.value.id);modelDraft.value.model = ''; modelDraft.value.credential = ''; modelDraft.value.endpoint = ''; }
// 展示注册表中的供应商名称，不接受自定义供应商。
function adapterName(id: string) { return modelAdapters.find(item => item.id === id)?.name ?? '适配器不可用'; }
const testOpen = ref(false);

const testResult = ref('');
const testDiagnostics = ref('');
const testImages = ref<string[]>([]);
const testVideos=ref<string[]>([]);
const testAudios=ref<string[]>([]);
const speechOptions=reactive({language:'Chinese',voiceDescription:'温柔的语气'});
const speechLanguages=['Chinese','English','Japanese','Korean','German','French','Russian','Portuguese','Spanish','Italian'];
const videoOptions=reactive({duration:8,width:768,height:1024,fps:30});
const testReferences=ref<MediaFile[]>([]);const testNegativePrompt=ref('');const testUploading=ref(false);
const imageVersions=reactive({image:0,'image-edit':0,video:0,speech:0});
const imageQueues=reactive({image:{waiting:0,running:0},'image-edit':{waiting:0,running:0},video:{waiting:0,running:0},speech:{waiting:0,running:0}});
const testKind = ref<Kind>('video');
const testModelId=ref('');
const speechTestModel=computed(()=>published.speech.models.find(model=>testModelId.value?model.id===testModelId.value:!model.priorityOnly&&model.enabled&&model.ready)?.model);
const testInput=ref('');const testSystemPrompt=ref('');const testHistory=ref<{role:'user'|'assistant';content:string}[]>([]);
watch(testSystemPrompt,()=>{testHistory.value=[];testResult.value='';});
const testFormRef=ref<FormInstance>();
const testForm=reactive({content:testInput,references:testReferences});
const testRules=computed<FormRules>(()=>({
  content:[{required:true,whitespace:true,message:testKind.value==='speech'?'请输入合成文本':isMediaKind(testKind.value)?'请输入正向提示词':'请输入消息内容',trigger:'blur'},{max:4000,message:'最多 4000 字符',trigger:'blur'}],
  references:['image-edit','video','speech'].includes(testKind.value)?[{type:'array',required:true,len:1,message:testKind.value==='speech'?'请选择一段参考音频':'请选择一张参考图片',trigger:'change'}]:[],
}));
// 更新统一上传组件的单图引用，并同步表单必填校验。
function updateTestReferences(files:MediaFile[]){testReferences.value=files;void testFormRef.value?.validateField('references').catch(()=>undefined);}

const dragged = ref<number | null>(null);
const saving=ref(false);const version=ref(0);const keyValue=ref('');const loadError=ref('');const testing=ref(false);const queued=ref(0);const running=ref(0);
const imageTest = computed(() => testKind.value==='image' || testKind.value==='image-edit');
const estimateTest = computed(() => imageTest.value || testKind.value==='speech');
const testEstimate = ref<MediaGenerationEstimate>();
const testCompleted = ref(false);
const testProgressNow = ref(Date.now());
const testProgress = computed(() => testCompleted.value ? 100 : imageGenerationPercent(testEstimate.value,testProgressNow.value));
watch(() => testOpen.value && testing.value && estimateTest.value, (show, _, onCleanup) => {
  if (!show) return;
  testProgressNow.value=Date.now();
  const progressTimer=window.setInterval(() => { testProgressNow.value=Date.now(); },250);
  onCleanup(() => window.clearInterval(progressTimer));
});
const pendingKeys=new Map<string,string>();
type ServerConfig={balances?:({id:string;provider:string}&BalanceView)[];version:number;queue:{waiting:number;running:number};limits:{concurrency:number;capacity:number;extraConcurrency:number;priorityCapacity:number};models:{priorityOnly?:boolean;id:string;model:string;endpoint?:string;provider?:string;enabled:boolean;configured:boolean;keyHint:string;credentialVersion:number}[];runtime:Record<string,{executions:number;failures:number;unavailableUntil:number;blocked?:boolean;code?:string}>};
type BalanceView={status:string;amounts:{currency:string;total:string;granted?:string;toppedUp?:string}[];checkedAt?:string|null;message?:string};
const balances=ref<Record<string,BalanceView>>({});
const balanceLoading=reactive({chat:false,image:false,'image-edit':false,video:false,speech:false});
const balanceSequence={chat:0,image:0,'image-edit':0,video:0,speech:0};
// 单独刷新已保存通道的余额，不阻塞配置页面或覆盖草稿。
async function refreshBalances(kind:Kind=selected.value,notify=false) {
  if(kind!=='chat'&&!isMediaKind(kind))return;
  const sequence=++balanceSequence[kind];balanceLoading[kind]=true;
  for(const model of published[kind].models)balances.value[model.provider+':'+model.id]={status:'loading',amounts:[]};
  try{const response=await adminRequest<{data:({id:string;provider:string}&BalanceView)[]}>('/ai/balances/refresh',{kind});if(sequence!==balanceSequence[kind])return;for(const value of response.data)balances.value[value.provider+':'+value.id]=value;if(notify){const failed=response.data.find(value=>value.status==='failed');if(failed)ElMessage.error(failed.message||'余额查询失败');}}
  catch(e){if(sequence===balanceSequence[kind]){const message=e instanceof Error?e.message:'余额查询失败';for(const model of published[kind].models)balances.value[model.provider+':'+model.id]={status:'failed',amounts:[],message};if(notify)ElMessage.error(message);}}
  finally{if(sequence===balanceSequence[kind])balanceLoading[kind]=false;}
}
// 展示供应商余额和单位，未知或失败不当作零余额。
function balanceLabel(model:Model) {
  const value=balances.value[model.provider+':'+model.id];
  if(!value)return model.ready?'待查询':'未配置 Key';
  if(value.status==='loading')return '查询中…';
  if(value.status==='available')return value.amounts.map(amount=>amount.currency==='POINTS'?amount.total+' 积分':amount.currency+' '+amount.total).join(' / ');
  return value.status==='pending'?'待查询':value.status==='unconfigured'?'未配置 Key':value.status==='unsupported'?'官网查看':'查询失败';
}
// 显示余额时间、充值赠金明细或可操作的失败原因。
function balanceHint(model:Model) {
  const value=balances.value[model.provider+':'+model.id];
  return [model.provider==='frwi'?'FRWI 厂商共用余额':null,value?.message,...(value?.amounts??[]).map(amount=>amount.toppedUp!==undefined?amount.currency+'：充值 '+amount.toppedUp+'，赠金 '+amount.granted:''),value?.checkedAt?'查询于 '+new Date(value.checkedAt).toLocaleString('zh-CN'):null].filter(Boolean).join('；')||'每 4 小时自动更新，可手动刷新';
}
// 加载真实文本模型配置及运行状态，与原型内存数据完全隔离。
async function load(quiet=false){try{const data=(await adminRequest<{data:ServerConfig}>('/ai/settings')).data;version.value=data.version;const value:Config={...data.limits,models:data.models.map(m=>({id:m.id,model:m.model,provider:m.provider??'openai',credential:m.id,endpoint:'',enabled:m.enabled,priorityOnly:m.priorityOnly===true,ready:m.configured,keyHint:m.keyHint,credentialVersion:m.credentialVersion,balance:'—'}))};drafts.chat=value;published.chat=structuredClone(value);const available=value.models.find(m=>!m.priorityOnly&&m.enabled&&m.ready&&!data.runtime[m.id]?.blocked&&(data.runtime[m.id]?.unavailableUntil??0)<=Date.now());Object.assign(runtime.chat,{current:available?.id??null,paused:!available,reason:!available?'通道耗尽':available===value.models.find(m=>!m.priorityOnly&&m.enabled&&m.ready)?'主模型优先':'故障自动切换',resetAt:Math.min(...Object.values(data.runtime).map(r=>r.unavailableUntil).filter(t=>t>Date.now()),Infinity)});if(!Number.isFinite(runtime.chat.resetAt!))runtime.chat.resetAt=null;for(const m of value.models){runtime.chat.executions[m.id]=data.runtime[m.id]?.executions??0;runtime.chat.errors[m.id]=data.runtime[m.id]?.failures??0;}loadError.value='';queued.value=data.queue.waiting;running.value=data.queue.running;for(const value of data.balances??[])balances.value[value.provider+':'+value.id]=value;}catch(e){const message=e instanceof Error?e.message:'加载失败';if(quiet)loadError.value=message;else ElMessage.error(message);}}
// 加载已实现的媒体配置，不将其混入文本模型或共用 Key。
async function loadImages(kind:'image'|'image-edit'|'video'|'speech'='image') {
  const data=(await adminRequest<{data:ServerConfig}>(imageEndpoint(kind))).data;
  imageVersions[kind]=data.version;imageQueues[kind]=data.queue;
  const value:Config={...data.limits,models:data.models.map(m=>({id:m.id,model:m.model,provider:'frwi',credential:m.id,endpoint:m.endpoint??'',enabled:m.enabled,priorityOnly:m.priorityOnly===true,ready:m.configured,keyHint:m.keyHint,credentialVersion:m.credentialVersion,balance:'—'}))};
  drafts[kind]=value;published[kind]=structuredClone(value);
  for(const model of value.models){runtime[kind].executions[model.id]=data.runtime[model.id]?.executions??0;runtime[kind].errors[model.id]=data.runtime[model.id]?.failures??0;}
  for(const item of data.balances??[])balances.value[item.provider+':'+item.id]=item;
  const available=value.models.find(m=>!m.priorityOnly&&m.enabled&&m.ready&&(data.runtime[m.id]?.code==='AI_QUOTA_EXHAUSTED'||!data.runtime[m.id]?.blocked&&(data.runtime[m.id]?.unavailableUntil??0)<=Date.now()));
  Object.assign(runtime[kind],{current:available?.id??null,paused:!available,reason:available?(kind==='speech'?'独立语音合成通道':kind==='video'?'独立图生视频通道':kind==='image'?'独立文生图通道':'独立图生图通道'):'通道暂不可用',resetAt:null});
}
watch(selected,()=>{if(isMediaKind(selected.value))void loadImages(selected.value).catch(e=>{ElMessage.error(e.message);});});
watch(editOpen,()=>{keyValue.value='';});
watch([editOpen, testOpen], () => emit('overlay', editOpen.value || testOpen.value));
const rules = { concurrency: [{ required: true, type: 'integer' as const, min: 1, max: 1000, message: '请输入 1–1000 的整数', trigger: 'change' }], capacity: [{ required: true, type: 'integer' as const, min: 1, max: 100000, message: '请输入 1–100000 的整数', trigger: 'change' }], extraConcurrency: [{ required: true, type: 'integer' as const, min: 0, max: 1000, message: '请输入 0–1000 的整数', trigger: 'change' }], priorityCapacity: [{ required: true, type: 'integer' as const, min: 0, max: 100000, message: '请输入 0–100000 的整数', trigger: 'change' }] };
const required = [{ required: true, whitespace: true, message: '请填写此项', trigger: 'blur' }];
// 格式化最近切换时间，尚未切换不显示虚构时间。
function time(value: number | null) { return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—'; }
// 调整主备顺序，保存前不改变当前运行模型。
function move(from: number, to: number) { if (to < 0 || to >= draft.value.models.length || from === to) return; const [item] = draft.value.models.splice(from, 1); if (item) draft.value.models.splice(to, 0, item); }
// 将拖动的模型插入目标位置，调整主备顺序。
function drop(index: number) { if (dragged.value !== null) move(dragged.value, index); dragged.value = null; }
// 编辑或新增一条模型配置，凭据字段只保存服务端引用名。
function edit(model?: Model) { editKind.value = selected.value; editId.value = model?.id ?? null; Object.assign(modelDraft.value, model ? { ...model } : { id: crypto.randomUUID(), priorityOnly:false, provider: '', model: '', endpoint: '', credential: '', enabled: false, ready: false,keyHint:'',credentialVersion:0,balance: '—' }); editOpen.value = true; }
// 校验模型字段后保存到当前类别草稿。
async function saveModel() {
  if (!await modelFormRef.value?.validate().catch(() => false)) return;
  if (!editingAdapter.value || !editingAdapter.value.models[editKind.value].includes(modelDraft.value.model) ) { ElMessage.error('请选择当前类型已注册的供应商、模型和连接'); return; }
  const endpoint = modelDraft.value.endpoint.trim();
  if(!isMediaKind(editKind.value) && endpoint && endpoint!==editingAdapter.value.defaultEndpoint){ElMessage.error('当前适配器使用供应商官方地址，留空即可');return;}
  if (endpoint) { try { const url = new URL(endpoint); if (url.protocol !== 'https:' || url.username || url.password) throw new Error(); } catch { ElMessage.error('请填写有效的 HTTPS 接口地址'); return; } }
  const key=keyValue.value.trim();if(key&&!(isMediaKind(editKind.value)?/^[\x21-\x7e]{1,503}$/:/^sk-[A-Za-z0-9_-]{16,500}$/).test(key)){ElMessage.error('请输入有效的 API Key');return;}
  if(!key&&!modelDraft.value.ready&&!pendingKeys.has(modelDraft.value.id)){ElMessage.error('请填写当前模型的 API Key');return;}
  if(key)pendingKeys.set(modelDraft.value.id,key);
  const list = drafts[editKind.value].models; const item = { ...modelDraft.value, model: modelDraft.value.model.trim(), credential: modelDraft.value.credential.trim(), endpoint,pendingKey:pendingKeys.has(modelDraft.value.id),ready:modelDraft.value.ready||pendingKeys.has(modelDraft.value.id),keyHint:key?'••••'+key.slice(-4):modelDraft.value.keyHint };
  const index = list.findIndex((m) => m.id === editId.value); if (index < 0) list.push(item); else list[index] = item;
  editOpen.value = false; ElMessage.success('已加入配置草稿');
}
// 保存当前类别完整配置，拒绝未就绪的启用项和不可用主模型。
async function save() {
  if(saving.value)return;if(!['chat','image','image-edit','video','speech'].includes(selected.value)){ElMessage.info('该类型适配器尚未接入');return;}
  if (!await formRef.value?.validate().catch(() => false)) return;
  const first = draft.value.models.find(model => !model.priorityOnly && model.enabled);
  if (!first?.enabled || !isModelConfigured(first.provider, first.model, first.credential, selected.value) || draft.value.models.some((m) =>!m.ready&&!pendingKeys.has(m.id)||m.enabled&&!isModelConfigured(m.provider,m.model,m.credential,selected.value))) { ElMessage.error('至少启用一个普通模型，每个模型都须配置独立 Key'); return; }
  let queueApplied=true;saving.value=true;try{const response=await adminRequest<{queueApplied:boolean}>(isMediaKind(selected.value)?imageEndpoint(selected.value)+'/settings':'/ai/settings',{version:isMediaKind(selected.value)?imageVersions[selected.value]:version.value,models:draft.value.models.map(m=>({provider:m.provider,model:m.model,id:m.id,enabled:m.enabled,priorityOnly:!!m.priorityOnly,...(isMediaKind(selected.value)?{endpoint:m.endpoint}:{}),...(pendingKeys.has(m.id)?{key:pendingKeys.get(m.id),credentialVersion:m.credentialVersion??0}:{})})),limits:{concurrency:draft.value.concurrency,capacity:draft.value.capacity,extraConcurrency:draft.value.extraConcurrency,priorityCapacity:draft.value.priorityCapacity}});queueApplied=response.queueApplied;pendingKeys.clear();if(isMediaKind(selected.value))await loadImages(selected.value);else await load();}catch(e){ElMessage.error(e instanceof Error?e.message:'保存失败');return;}finally{saving.value=false;}
  emit('audit', '保存模型配置', title.value); if(queueApplied)ElMessage.success('配置已保存');else ElMessage.warning('配置已保存，唤醒通知暂不可用，待恢复后生效');
}
// 恢复已保存的当前类别配置，不影响其他类别。
function discard() { pendingKeys.clear();drafts[selected.value] = structuredClone(toRaw(active.value)); ElMessage.success('已恢复已保存配置'); }
// 返回已保存配置的首项并解除暂停，不使用尚未保存的草稿。
async function reset(){if(selected.value!=='chat')return;try{await adminRequest('/ai/reset',{});await load();}catch(e){ElMessage.error(e instanceof Error?e.message:'重置失败');}}
// 使用自动容灾或指定模型测试，指定时失败不切换，可继续多轮对话。
async function runTest() {
  if(!['chat','image','image-edit','video','speech'].includes(testKind.value)||testing.value||testUploading.value)return;
  if(!await testFormRef.value?.validate().catch(()=>false))return;
  if(testing.value||testUploading.value)return;
  if(isMediaKind(testKind.value)) {
    const kind=testKind.value;
    testing.value=true;testResult.value='';testImages.value=[];testVideos.value=[];testAudios.value=[];
    testEstimate.value=undefined;testCompleted.value=false;
    try {
      const result=await generateAITask({
        kind,...(kind==='image-edit'||kind==='video'?{imageFileId:testReferences.value[0]!.id}:{}),
        ...(kind==='speech'?{audioFileId:testReferences.value[0]!.id,...speechOptions}:kind==='video'?videoOptions:{negativePrompt:testNegativePrompt.value}),
        priority:'high',prompt:testInput.value,...(testModelId.value?{modelId:testModelId.value}:{}),
      },undefined,estimate=>{testEstimate.value=estimate;});
      testCompleted.value=kind!=='video';
      const config=await getAppConfig();
      testImages.value=(result.images??[]).map(image=>resourceUrl(image.path,config.resourceDomain));
      testVideos.value=(result.videos??[]).map(video=>resourceUrl(video.path,config.resourceDomain));
      testAudios.value=(result.audios??[]).map(audio=>resourceUrl(audio.path,config.resourceDomain));
      testResult.value=result.text;
      await loadImages(kind);
    } catch(e) { ElMessage.error(e instanceof Error?e.message:'生成失败'); }
    finally { testing.value=false; }
    return;
  }
  if(testKind.value!=='chat'||testing.value)return;
  const text=testInput.value;
  testing.value=true;testResult.value='';
  try{
    const history=[...testHistory.value];
    while(history.reduce((sum,message)=>sum+message.content.length,0)+text.length>12000||history.length>=20)history.shift();
    const result=await generateAITask({kind:'chat-test',systemPrompt:testSystemPrompt.value,messages:[...history,{role:'user',content:text}],...(testModelId.value?{modelId:testModelId.value}:{})});
    testResult.value=result.text;
    testDiagnostics.value=result.attempts.map(attempt=>attempt.model+'：'+attempt.status).join('\n')+'\nToken：'+(result.usage?.totalTokens??'—')+'\n执行耗时：'+formatDurationSeconds(result.elapsedMs);
    testHistory.value=[...history,{role:'user',content:text},{role:'assistant',content:result.text}];testInput.value='';await load();
  }catch(e){ElMessage.error(e instanceof Error?e.message:'测试失败');}finally{testing.value=false;}

}
// 打开当前类别的测试，明确使用已保存的路由配置。
function openTest() { testEstimate.value=undefined;testCompleted.value=false;testAudios.value=[];Object.assign(speechOptions,{language:'Chinese',voiceDescription:'温柔的语气'});testVideos.value=[];Object.assign(videoOptions,{duration:8,width:768,height:1024,fps:30});testImages.value=[];testReferences.value=[];testNegativePrompt.value='';testModelId.value=''; testKind.value = selected.value; testHistory.value=[];testSystemPrompt.value='';testInput.value='';testResult.value = ''; testDiagnostics.value = ''; testOpen.value = true;void nextTick(()=>testFormRef.value?.clearValidate()); }
const timer = window.setInterval(() => { if(runtime.chat.resetAt && Date.now()>=runtime.chat.resetAt&&!dirty.value&&!editOpen.value){runtime.chat.resetAt=null;void load(true);} }, 1000);
onMounted(()=>{void load(true);if(isMediaKind(selected.value))void loadImages(selected.value).catch(e=>{loadError.value=e.message;});});
onUnmounted(() => {pendingKeys.clear();keyValue.value='';window.clearInterval(timer);});
</script>

<template>
  <section class="model-configuration">
    <el-alert v-if="loadError" :title="loadError" type="error" :closable="false" />
    <el-tabs v-model="selected" class="model-category-tabs"><el-tab-pane v-for="category in categories" :key="category.id" :label="category.title" :name="category.id" /></el-tabs>
    <el-card shadow="never"><template #header><div class="model-card-heading"><strong>{{ title }}</strong><AdminActions><AdminButton :disabled="!['chat','image','image-edit','video','speech'].includes(selected)" @click="openTest">测试</AdminButton><AdminButton @click="emit('tasks')">任务列表</AdminButton></AdminActions></div></template>
      <div class="model-runtime"><div class="current-line"><span>当前模型：</span><el-tag :type="state.paused ? 'danger' : 'primary'">{{ currentName }}</el-tag><AdminButton v-if="selected==='chat'" :icon="Refresh" @click="reset()">重置到默认模型</AdminButton><el-tag v-if="dirty" type="warning" effect="plain">有未保存修改</el-tag></div><div>最近切换：{{ time(state.switchedAt) }} <span class="runtime-reason">{{ state.reason }}</span></div><div>队列中：{{isMediaKind(selected)?imageQueues[selected].waiting:queued}} · 执行中：{{isMediaKind(selected)?imageQueues[selected].running:running}} <span v-if="state.paused" class="paused-text">已暂停接收新任务</span></div><div v-if="state.resetAt">自动重置：{{ time(state.resetAt) }}</div></div>
      <el-form ref="formRef" :model="draft" :rules="rules" :disabled="!['chat','image','image-edit','video','speech'].includes(selected)" label-position="top" class="model-limits">
        <el-form-item label="基础并行上限" prop="concurrency"><el-input-number v-model="draft.concurrency" :min="1" :max="isMediaKind(selected)?20:1000" controls-position="right" /><p class="model-hint">普通任务最多占用基础名额；优先任务也可使用。</p></el-form-item>
        <el-form-item label="基础等待容量" prop="capacity"><el-input-number v-model="draft.capacity" :min="1" :max="isMediaKind(selected)?1000:100000" controls-position="right" /><p class="model-hint">普通和优先任务共用，优先任务排在普通任务前面。</p></el-form-item>
        <el-form-item label="扩展并行上限" prop="extraConcurrency"><el-input-number v-model="draft.extraConcurrency" :min="0" :max="isMediaKind(selected)?20:1000" controls-position="right" /><p class="model-hint">仅供优先任务使用，普通任务不可占用。</p></el-form-item>
        <el-form-item label="优先扩充容量" prop="priorityCapacity"><el-input-number v-model="draft.priorityCapacity" :min="0" :max="isMediaKind(selected)?1000:100000" controls-position="right" /><p class="model-hint">基础等待容量用完后，仅优先任务可使用这部分额外名额。填 0 时仍可优先排队。</p></el-form-item>
      </el-form>
      <AdminToolbar class="model-list-heading"><div><strong>模型列表</strong><p class="model-hint">拖动调整顺序，普通任务按顺序调用普通模型。显式选用优先模型时，通道故障可转入普通容灾顺序。</p></div><template #aside><AdminButton :icon="Plus" :disabled="!['chat','image','image-edit','video','speech'].includes(selected) || draft.models.length>=(isMediaKind(selected)?10:4)" @click="edit()">添加模型</AdminButton></template></AdminToolbar>
      <AdminTable :data="draft.models" row-key="id">
        <el-table-column label="排序" width="64"><template #default="{ $index }"><div class="sort-actions" @dragover.prevent @drop.prevent="drop($index)"><span draggable="true" class="drag-handle" title="拖动排序" @dragstart="dragged = $index" @dragend="dragged = null"><el-icon><Rank /></el-icon></span></div></template></el-table-column>
        <el-table-column label="模型" min-width="250"><template #default="{row, $index}"><div @dragover.prevent @drop.prevent="drop($index)" class="model-name"><span>{{ adapterName(row.provider) }} · {{ row.model }}</span><el-tag v-if="row.priorityOnly" size="small" type="warning">优先模型</el-tag><el-tag v-else size="small" :type="row.id === draft.models.find(m=>!m.priorityOnly&&m.enabled)?.id ? 'primary' : 'info'">{{ row.id === draft.models.find(m=>!m.priorityOnly&&m.enabled)?.id ? '主模型' : '备用' }}</el-tag><el-tag v-if="!row.ready" size="small" type="warning">未配置 Key</el-tag></div><small class="model-hint">{{row.keyHint || '未配置独立 Key'}}</small></template></el-table-column>
        <el-table-column label="状态" width="105"><template #default="{row}"><el-switch v-model="row.enabled" inline-prompt active-text="启用" inactive-text="停用" :aria-label="`启用${row.model}`" /></template></el-table-column>
        <el-table-column label="余额" min-width="185"><template #header><span>余额</span><AdminButton v-if="selected==='chat'||isMediaKind(selected)" link :icon="Refresh" :loading="balanceLoading[isMediaKind(selected)?selected:'chat']" aria-label="刷新余额" @click="refreshBalances(selected,true)" /></template><template #default="{row}"><el-tooltip :content="balanceHint(row)" placement="top"><a v-if="row.provider==='openai'" href="https://platform.openai.com/settings/organization/billing/overview" target="_blank" rel="noopener noreferrer" class="model-hint">官网查看</a><span v-else class="model-hint">{{ balanceLabel(row) }}</span></el-tooltip></template></el-table-column>
        <el-table-column label="执行次数" width="100"><template #default="{row}">{{ state.executions[row.id] ?? 0 }}</template></el-table-column><el-table-column label="异常次数" width="100"><template #default="{row}">{{ state.errors[row.id] ?? 0 }}</template></el-table-column>
        <el-table-column label="操作" width="80"><template #default="{row}"><AdminActions><AdminButton link type="primary" @click="edit(row)">编辑</AdminButton></AdminActions></template></el-table-column>
      </AdminTable>
      <el-alert v-if="selected==='chat'" class="fallback-note" type="info" :closable="false" show-icon title="按顺序切换，跳过停用、未配置 Key、冷却或阻断通道。临时故障冷却 10 分钟；鉴权、余额及权限错误需更新配置或手动重置。" />
      <AdminActions class="model-save"><AdminButton type="primary" :loading="saving" :disabled="saving" @click="save">保存{{ categories.find(c => c.id === selected)?.title }}配置</AdminButton><AdminButton :disabled="!dirty" @click="discard">放弃修改</AdminButton></AdminActions>
    </el-card>
    <el-dialog v-model="editOpen" :title="editId ? '编辑模型' : '添加模型'" width="580px" :close-on-click-modal="false" destroy-on-close>
      <el-form ref="modelFormRef" :model="modelDraft" label-position="top">
        <el-form-item label="供应商" prop="provider" :rules="required"><el-select v-model="modelDraft.provider" placeholder="选择已适配供应商" @change="changeAdapter"><el-option v-for="adapter in availableAdapters" :key="adapter.id" :label="adapter.name" :value="adapter.id" /></el-select></el-form-item>
        <el-form-item label="模型标识" prop="model" :rules="required"><el-select v-model="modelDraft.model" :disabled="!editingAdapter" placeholder="选择适配器支持的模型"><el-option v-for="model in editingAdapter?.models[editKind] ?? []" :key="model" :label="model" :value="model" /></el-select></el-form-item>
        <el-form-item v-if="['openai','deepseek','frwi'].includes(modelDraft.provider)" label="API Key" required><el-input v-model="keyValue" type="password" show-password autocomplete="off" maxlength="503" :placeholder="modelDraft.keyHint ? '留空保留当前模型 Key' : '填写当前模型的 API Key'" /><p class="model-hint">{{modelDraft.keyHint ? '当前：'+modelDraft.keyHint+' · ' : ''}}仅用于当前模型{{modelDraft.pendingKey?' · 有待保存修改':''}}</p></el-form-item>
        <el-form-item label="优先模型"><el-switch v-model="modelDraft.priorityOnly" /></el-form-item>
        <el-form-item label="接口地址"><el-input v-model="modelDraft.endpoint" placeholder="留空使用默认地址" maxlength="500" /></el-form-item>
      </el-form><template #footer><AdminButton @click="editOpen=false">取消</AdminButton><AdminButton type="primary" @click="saveModel">保存到草稿</AdminButton></template>
    </el-dialog>
    <el-dialog v-model="testOpen" title="模型测试" width="560px" :close-on-click-modal="false" :close-on-press-escape="!testUploading" :show-close="!testUploading">
      <el-form ref="testFormRef" :model="testForm" :rules="testRules" :validate-on-rule-change="false" :disabled="testing||testUploading" label-position="top">
        <el-form-item label="调用模型"><el-select v-model="testModelId" :placeholder="isMediaKind(testKind)?'自动选择':'自动选择（允许容灾）'" @change="testHistory=[];testResult=''"><el-option :label="isMediaKind(testKind)?'自动选择':'自动选择（允许容灾）'" value="" /><el-option v-for="model in published[testKind].models" :key="model.id" :label="adapterName(model.provider)+' · '+model.model+(model.priorityOnly?'（优先模型）':'')" :value="model.id" :disabled="!model.enabled||!model.ready" /></el-select></el-form-item>
        <p v-if="testModelId" class="model-hint">{{ published[testKind].models.find(m=>m.id===testModelId)?.priorityOnly ? '优先调用所选模型，通道故障时按普通模型顺序切换。' : '仅调用所选模型，失败不自动切换。' }}</p>
        <el-form-item v-if="['image-edit','video','speech'].includes(testKind)" :label="testKind==='speech'?'参考音频':'参考图片'" prop="references"><AdminMediaUpload :model-value="testReferences" :mode="testKind==='speech'?'audio':'image'" :limit="1" :disabled="testing" @update:model-value="updateTestReferences" @busy="testUploading=$event" /></el-form-item>
        <el-form-item v-if="testKind==='chat'" label="系统提示词"><el-input v-model="testSystemPrompt" type="textarea" :rows="4" maxlength="16000" placeholder="可留空，填写内容将原样发送" /></el-form-item>
        <el-form-item :label="testKind==='speech'?'合成文本':isMediaKind(testKind)?'正向提示词':'消息内容'" prop="content"><el-input v-model="testInput" type="textarea" :rows="3" maxlength="4000" :placeholder="testKind==='speech'?'输入希望角色说出的内容':testKind==='video'?'描述人物动作、镜头和画面变化':isMediaKind(testKind)?'描述你想生成的图片':'输入测试消息'" /></el-form-item>
        <el-form-item v-if="testKind==='image'||testKind==='image-edit'" label="负面提示词"><el-input v-model="testNegativePrompt" type="textarea" :rows="2" maxlength="4000" placeholder="填写希望避免出现的内容" /></el-form-item>
        <template v-if="testKind==='speech'">
          <el-form-item v-if="speechTestModel==='voxcpm'" label="语气描述"><el-input v-model="speechOptions.voiceDescription" maxlength="1000" placeholder="例如：温柔、轻快、略带笑意" /></el-form-item>
          <el-form-item v-if="speechTestModel==='qwen3-tts'" label="合成语言" required><el-select v-model="speechOptions.language"><el-option v-for="language in speechLanguages" :key="language" :label="({Chinese:'中文',English:'英语',Japanese:'日语',Korean:'韩语',German:'德语',French:'法语',Russian:'俄语',Portuguese:'葡萄牙语',Spanish:'西班牙语',Italian:'意大利语'} as Record<string,string>)[language]" :value="language" /></el-select></el-form-item>
        </template>
        <template v-if="testKind==='video'">
          <el-form-item label="视频时长（秒）" required><el-input-number v-model="videoOptions.duration" :min="1" :max="60" :precision="0" /></el-form-item>
          <el-form-item label="视频尺寸" required><el-select :model-value="videoOptions.width+'x'+videoOptions.height" @change="(value:string)=>{const [width,height]=value.split('x').map(Number);videoOptions.width=width!;videoOptions.height=height!;}"><el-option label="768 × 1024（3:4）" value="768x1024" /><el-option label="1024 × 768（4:3）" value="1024x768" /><el-option label="1024 × 1024（1:1）" value="1024x1024" /></el-select></el-form-item>
          <el-form-item label="帧率" required><el-input-number v-model="videoOptions.fps" :min="16" :max="60" :precision="0" /></el-form-item>
        </template>
      </el-form>
      <audio v-for="url in testAudios" :key="url" :src="url" controls preload="metadata" style="width:100%;margin-top:16px" />
      <video v-for="url in testVideos" :key="url" :src="url" controls preload="metadata" style="width:100%;max-height:400px;object-fit:contain;margin-top:16px" />
      <el-progress v-if="estimateTest && (testing || testCompleted)" :percentage="testProgress"
        :status="testCompleted ? 'success' : undefined" :aria-label="testKind==='speech' ? '语音合成进度' : '图片生成进度'" />
      <el-image v-for="url in testImages" :key="url" :src="url" :preview-src-list="testImages" preview-teleported fit="contain" style="width:100%;max-height:400px;margin-top:16px" />
      <pre v-if="testResult" class="model-test-result">{{testResult}}</pre>
      <pre v-if="testKind === 'chat' && testResult && testDiagnostics" class="model-test-result">{{testDiagnostics}}</pre>
      <template #footer><AdminButton :disabled="testUploading" @click="testOpen=false">关闭</AdminButton><AdminButton type="primary" :loading="testing" :disabled="testing||testUploading" @click="runTest">运行测试</AdminButton></template>
    </el-dialog>
  </section>
</template>

<style scoped>
.model-category-tabs :deep(.el-tabs__header){margin-bottom:18px}.model-card-heading,.current-line,.model-name{display:flex;align-items:center;gap:12px}.model-card-heading{justify-content:space-between}.model-card-heading strong{font-size:15px}.model-runtime{font-size:12px;color:var(--el-text-color-regular);line-height:2.2;margin-bottom:22px}.current-line{flex-wrap:wrap;margin-bottom:6px;gap:8px}.runtime-reason{color:var(--el-text-color-secondary);margin-left:8px}.paused-text{color:var(--el-color-danger);margin-left:12px}.model-limits{display:grid;grid-template-columns:1fr 1fr;gap:0 24px}.model-limits :deep(.el-input-number){width:100%}.model-hint{color:var(--el-text-color-secondary);font-size:12px;line-height:1.7;margin:6px 0 0}.model-list-heading{margin-top:12px}.model-list-heading strong{font-size:13px}.sort-actions{display:flex;align-items:center;gap:4px}.drag-handle{cursor:grab;padding:6px;color:#8c99ad}.model-name{gap:7px;flex-wrap:wrap}.fallback-note{margin-top:22px}.model-save{margin-top:20px}.test-scenarios{display:flex;flex-direction:column;align-items:flex-start}.model-test-result{white-space:pre-wrap;font:12px/1.9 inherit;padding:14px;background:var(--el-fill-color-light);border-radius:8px;margin-top:18px}@media(max-width:767px){.model-limits{grid-template-columns:1fr}.model-card-heading{align-items:flex-start;gap:12px;flex-wrap:wrap}.model-runtime{line-height:2}.model-name{min-width:170px}}
</style>
