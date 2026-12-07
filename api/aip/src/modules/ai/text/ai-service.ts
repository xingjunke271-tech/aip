import { modelCandidates } from '../channels/model-routing.js';
import { z } from 'zod';
import type pg from 'pg';
import { configuredOpenAIClient } from '../providers/openai-config.js';
import { OpenAIError, type OpenAITextInput, type OpenAITextResult } from '../providers/openai.js';
import { readAIKey,writeAIKey } from '../channels/ai-credentials.js';
import { createHash } from 'node:crypto';
import { createDeepSeekClient } from '../providers/deepseek.js';
import { supportsTextModel, type TextProvider } from '../providers/text-providers.js';

export const supportedModels = ['gpt-4.1-mini', 'gpt-4.1', 'gpt-5-mini', 'gpt-5', 'deepseek-flash', 'deepseek-v4-pro'] as const;
export const defaultLimits = { concurrency:2,capacity:50,extraConcurrency:0,priorityCapacity:20 };
const limitsSchema=z.object({concurrency:z.number().int().min(1).max(1000),capacity:z.number().int().min(1).max(100000),extraConcurrency:z.number().int().min(0).max(1000),priorityCapacity:z.number().int().min(0).max(100000)}).strict();
export const modelIdSchema=z.string().regex(/^[a-zA-Z0-9_.:-]{1,100}$/);
export const modelSettingsSchema = z.object({ version: z.number().int().nonnegative(), limits:limitsSchema.default(defaultLimits), models: z.array(z.object({ id:modelIdSchema.optional(),provider:z.enum(['openai','deepseek']).default('openai'),model: z.enum(supportedModels),enabled: z.boolean(),priorityOnly:z.boolean().optional(),key:z.preprocess(value=>typeof value==='string'&&!value.trim()?undefined:value,z.string().trim().regex(/^sk-[A-Za-z0-9_-]{16,500}$/).optional()),credentialVersion:z.number().int().nonnegative().optional() }).strict()).min(1).max(4).refine(list => list.some(model => model.enabled && !model.priorityOnly) && new Set(list.map(m => m.id??m.model)).size === list.length && list.every(m=>supportsTextModel(m.provider,m.model))) }).strict();
type Runtime = Record<string, { failures: number; executions: number; unavailableUntil: number; blocked?:boolean;code?: string }>;
export type ModelSettings = { version: number; models: { id?:string;provider?:TextProvider;model: string;enabled: boolean;priorityOnly?:boolean;configured?:boolean;keyHint?:string;credentialVersion?:number;fingerprint?:string }[]; runtime: Runtime; limits?:typeof defaultLimits };
export type Attempt = { channelId?:string;provider?:TextProvider;credentialVersion?:number;model: string; status: 'completed' | 'failed'; code?: string; elapsedMs: number; usage?: OpenAITextResult['usage']; upstreamResponse?: unknown; upstreamRequest?: unknown };
export type RoutedResult = OpenAITextResult & { provider: TextProvider; attempts: Attempt[] };

// 按显式选择和优先标识生成文本容灾顺序。
export function selectTextModels(settings: ModelSettings, modelId?: string, expectedModel?: string) {
  const available = (item: ModelSettings['models'][number]) => {
    const state = settings.runtime[item.id ?? item.model];
    return item.enabled && item.configured !== false && (state?.code === 'AI_QUOTA_EXHAUSTED' || !state?.blocked && (state?.unavailableUntil ?? 0) <= Date.now());
  };
  const selected = settings.models.find(item => (item.id ?? item.model) === modelId);
  if (modelId !== undefined) {
    if (!selected) throw new OpenAIError('AI_SELECTED_MODEL_NOT_FOUND', 400, '指定模型配置不存在');
    if (expectedModel !== undefined && selected.model !== expectedModel) throw new OpenAIError('AI_SELECTED_MODEL_CHANGED', 409, '指定模型配置已变更，请重新选择并提交');
    if (!selected.enabled) throw new OpenAIError('AI_SELECTED_MODEL_DISABLED', 400, '指定模型已停用');
    if (selected.configured === false && !selected.priorityOnly) throw new OpenAIError('AI_NOT_CONFIGURED', 503, '指定模型尚未配置 Key');
    if (!selected.priorityOnly && !available(selected)) throw new OpenAIError('AI_SELECTED_MODEL_UNAVAILABLE', 503, '指定模型暂不可用，请更新配置或重置后重试');
  }
  const candidates = modelCandidates(settings.models, selected, available);
  if (!candidates.length) throw new OpenAIError('AI_MODELS_UNAVAILABLE', 503, '所有模型暂不可用，请稍后重试或重置模型');
  return candidates;
}

// 读取已发布的文本模型顺序，未配置时使用后端默认模型。
export async function readModelSettings(pool: pg.Pool): Promise<ModelSettings> {
  const rows = (await pool.query("select * from ai_settings where id='chat'")).rows;
  if (rows.length > 1) throw new OpenAIError('AI_CONFIG_INVALID', 503, '模型配置异常');
  const row=rows[0]??{version:0,models:[{model:configuredOpenAIClient().status().model,enabled:true}],runtime:{},limits:defaultLimits};
  const models:ModelSettings['models']=row.models.map((m:{id?:string;provider?:TextProvider;model:string;enabled:boolean;priorityOnly?:boolean})=>({id:m.id??`legacy-${m.model}`,provider:m.provider??'openai',model:m.model,enabled:m.enabled,priorityOnly:m.priorityOnly===true}));
  const keys=(await pool.query('select id,key_hint,version from ai_connections where id=any($1::text[])',[models.map(m=>`${m.provider??'openai'}:${m.id}`)])).rows;
  const runtime: Runtime = row.runtime ?? {};
  // 兼容旧版已因余额不足阻断的通道，保留错误码和计数。
  for (const state of Object.values(runtime)) {
    if (state.code === 'AI_QUOTA_EXHAUSTED') {
      state.blocked = false;
      state.unavailableUntil = 0;
    }
  }
  return { version: row.version, models:models.map(m=>{const key=keys.find(k=>k.id===`${m.provider??'openai'}:${m.id}`);return {...m,configured:!!key,keyHint:key?`••••${key.key_hint}`:'',credentialVersion:key?.version??0};}),runtime,limits:row.limits??defaultLimits };
}

// 在统一事务锁内保存模型顺序或重置容灾状态，配置更新检查版本。
export async function saveModelSettings(pool: pg.Pool, actor: string | null, draft?: z.input<typeof modelSettingsSchema>) {
  const db = await pool.connect();
  try {
    await db.query('begin'); await db.query("select pg_advisory_xact_lock(hashtextextended('ai-settings:chat',0))");
    const rows = (await db.query("select * from ai_settings where id='chat'")).rows;
    const version = rows[0]?.version ?? 0;
    if (draft && draft.version !== version) throw new OpenAIError('AI_VERSION_CONFLICT', 409, '模型配置已更新，请刷新后重试');
    const models = (draft?.models ?? rows[0]?.models ?? [{ model: configuredOpenAIClient().status().model, enabled: true }]).map((m:{id?:string;provider?:TextProvider;model:string;enabled:boolean;priorityOnly?:boolean})=>({id:m.id??`legacy-${m.model}`,provider:m.provider??'openai',model:m.model,enabled:m.enabled,priorityOnly:m.priorityOnly===true}));
    const limits=draft?.limits ?? rows[0]?.limits ?? defaultLimits;
    const runtime:Runtime={};for(const model of models){const old=rows[0]?.runtime?.[model.id];const same=rows[0]?.models?.some((item:{id?:string;provider?:TextProvider;model:string})=>(item.id??`legacy-${item.model}`)===model.id&&item.model===model.model&&(item.provider??'openai')===model.provider);if(old)runtime[model.id]=draft&&same?old:{executions:old.executions,failures:old.failures,unavailableUntil:0,blocked:false};}
    for(const model of [...draft?.models??[]].sort((a,b)=>(a.id??a.model).localeCompare(b.id??b.model))){if(typeof model.key==='string'&&model.key.trim()){const id=model.id??`legacy-${model.model}`;await writeAIKey(db,actor,model.key.trim(),model.credentialVersion??0,id,model.provider??'openai');if(runtime[id])runtime[id]={...runtime[id],unavailableUntil:0,blocked:false,code:undefined};}}
    const configured=(await db.query('select id from ai_connections where id=any($1::text[])',[models.map((m:{id:string;provider?:TextProvider})=>`${m.provider??'openai'}:${m.id}`)])).rows;
    if(draft&&models.some((m:{id:string;provider?:TextProvider})=>!configured.some(row=>row.id===`${m.provider??'openai'}:${m.id}`)))throw new OpenAIError('AI_KEY_REQUIRED',400,'每条模型配置都必须填写独立 Key');
    // 容量更新与同类任务的入队、领取按同一把锁串行提交。
    await db.query("select pg_advisory_xact_lock(hashtextextended('ai-admission:chat',0))");
    if (rows.length) await db.query("update ai_settings set models=$1,runtime=$3,version=$2,updated_at=now() where id='chat'", [JSON.stringify(models), version + 1,JSON.stringify(runtime)]);
    else await db.query("insert into ai_settings (id,models,runtime,version) values ('chat',$1,$3,$2)", [JSON.stringify(models), version + 1,JSON.stringify(runtime)]);
    await db.query("update ai_settings set limits=$1 where id='chat'",[JSON.stringify(limits)]);
    await db.query('insert into admin_audit_logs (admin_user_id,action,target_id) values ($1,$2,$3)', [actor, draft ? 'ai.settings.save' : 'ai.settings.reset', 'chat']);
    await db.query('commit');
  } catch (error) { await db.query('rollback'); throw error; } finally { db.release(); }
  return readModelSettings(pool);
}

// 记录单次通道执行结果，旧配置的迟到结果不覆盖新配置状态。
async function recordAttempt(pool: pg.Pool, attempt: Attempt, cooldown: boolean) {
  const db = await pool.connect();
  try {
    await db.query('begin'); await db.query("select pg_advisory_xact_lock(hashtextextended('ai-settings:chat',0))");
    const row = (await db.query("select version,models,runtime from ai_settings where id='chat'")).rows[0];
    const currentModel=row?.models?.find((model:{id?:string;model:string})=>(model.id??`legacy-${model.model}`)===(attempt.channelId??attempt.model));
    if (row&&currentModel) {
      const runtime: Runtime = row.runtime ?? {};
      const id=attempt.channelId??attempt.model;const previous=runtime[id];
      const credential=(await db.query('select version from ai_connections where id=$1',[`${attempt.provider??'openai'}:${id}`])).rows[0];
      const sameConnection=currentModel.model===attempt.model&&(currentModel.provider??'openai')===(attempt.provider??'openai')&&credential?.version===attempt.credentialVersion;
      if (attempt.code === 'AI_CANCELLED') {
        runtime[id] = { failures:0,unavailableUntil:0,...previous,executions:(previous?.executions ?? 0)+1 };
      } else {
        runtime[id] = { executions: (previous?.executions ?? 0) + 1, failures: (previous?.failures ?? 0) + (attempt.status === 'failed' ? 1 : 0),unavailableUntil:sameConnection&&attempt.code==='AI_QUOTA_EXHAUSTED'?0:sameConnection&&cooldown?(previous?.unavailableUntil&&previous.unavailableUntil>Date.now()?previous.unavailableUntil:Date.now()+600000):previous?.unavailableUntil??0,blocked:sameConnection?['AI_AUTH_FAILED','AI_MODEL_FORBIDDEN','AI_MODEL_NOT_FOUND','AI_SECRET_UNAVAILABLE','AI_NOT_CONFIGURED'].includes(attempt.code??''):previous?.blocked??false, ...((sameConnection?attempt.code:previous?.code) ? { code:sameConnection?attempt.code:previous?.code } : {}) };
      }
      await db.query("update ai_settings set runtime=$1 where id='chat' and version=$2", [JSON.stringify(runtime), row.version]);
    }
    await db.query('commit');
  } catch (error) { await db.query('rollback'); throw error; } finally { db.release(); }
}

// 只按调用故障切换通道。回复格式由业务处理，不检查正文，也不因格式问题切换或冷却。
export async function routeText(input: OpenAITextInput, settings: ModelSettings, record: (attempt: Attempt, cooldown: boolean) => Promise<void>, signal: AbortSignal, makeClient: (model: string,id:string) => ReturnType<typeof configuredOpenAIClient>, modelId?: string, expectedModel?: string, onModelSelected?: (model: string) => Promise<void>): Promise<RoutedResult> {
  const candidates = selectTextModels(settings, modelId, expectedModel);
  const selectedPriority = settings.models.some(item => (item.id ?? item.model) === modelId && item.priorityOnly);
  const recoverable = new Set(['AI_TIMEOUT', 'AI_CONNECTION_FAILED', 'AI_UPSTREAM_FAILED', 'AI_RATE_LIMITED']);
  const channelFailures=new Set(['AI_AUTH_FAILED','AI_QUOTA_EXHAUSTED','AI_MODEL_FORBIDDEN','AI_MODEL_NOT_FOUND','AI_SECRET_UNAVAILABLE','AI_NOT_CONFIGURED']);
  const attempts: Attempt[] = [];
  const invalidKeys=new Set<string>();
  for (const item of candidates) {
    if(item.fingerprint&&invalidKeys.has(item.fingerprint))continue;
    signal.throwIfAborted(); let start = performance.now();
    try {
      const client = makeClient(item.model,item.id??item.model);
      await onModelSelected?.(item.model);
      signal.throwIfAborted();
      start = performance.now();
      const result = await client.generateText(input, signal);
      signal.throwIfAborted();
      const attempt: Attempt = { channelId:item.id??item.model,provider:item.provider??'openai',credentialVersion:item.credentialVersion,model: item.model, status: 'completed', upstreamResponse: result.upstreamResponse, upstreamRequest: result.upstreamRequest, usage: result.usage, elapsedMs: Math.round(performance.now() - start) };
      attempts.push(attempt); await record(attempt, false);
      return { ...result, provider: item.provider ?? 'openai', elapsedMs:attempts.reduce((sum,a)=>sum+a.elapsedMs,0), attempts };
    } catch (error) {
      if (!(error instanceof OpenAIError)) throw error;
      const attempt: Attempt = { channelId:item.id??item.model,provider:item.provider??'openai',credentialVersion:item.credentialVersion,model: item.model, status: 'failed', code: error.code, upstreamResponse: error.upstreamResponse, upstreamRequest: error.upstreamRequest, usage: error.usage ?? null, elapsedMs: Math.round(performance.now() - start) };
      attempts.push(attempt); const canSwitch = (modelId === undefined || selectedPriority) && (recoverable.has(error.code)||channelFailures.has(error.code)) && !signal.aborted;
      if(item.fingerprint&&error.code==='AI_AUTH_FAILED')invalidKeys.add(item.fingerprint);
      if (error.code !== 'AI_CANCELLED' || attempt.upstreamRequest !== undefined) {
        await record(attempt,recoverable.has(error.code)&&!signal.aborted);
      }
      if (!canSwitch) throw Object.assign(error, { attempts });
    }
  }
  throw Object.assign(new OpenAIError('AI_MODELS_EXHAUSTED', 503, '可用模型均执行失败，请查看任务原因'), { attempts });
}

// 按用户路由规则调用模型，并将每次选中的模型通知任务执行者。
export async function generateRoutedText(pool: pg.Pool, input: OpenAITextInput, signal: AbortSignal, modelId?: string, expectedModel?: string, fixed?: { modelId: string | null }, onModelSelected?: (model: string) => Promise<void>) {
  const settings = await readModelSettings(pool);
  if (fixed && modelId === undefined) {
    const primary = settings.models.find(item => !item.priorityOnly);
    const reserved = settings.models.some(item => item.id === fixed.modelId && item.priorityOnly);
    modelId = (!reserved && fixed.modelId) || primary?.id || primary?.model;
    if (modelId === undefined) throw new OpenAIError('AI_MODELS_UNAVAILABLE',503,'普通用户聊天模型未配置');
  }
  const candidates = selectTextModels(settings, modelId, expectedModel);
  const clients=new Map<string,ReturnType<typeof configuredOpenAIClient>|OpenAIError>();
  for(const item of candidates){if(!item.enabled||!item.configured)continue;const id=item.id!;try{const key=await readAIKey(pool,id,item.provider??'openai');item.fingerprint=createHash('sha256').update((item.provider??'openai')+':'+key).digest('hex');clients.set(id,item.provider==='deepseek'?createDeepSeekClient(key,item.model):configuredOpenAIClient(item.model,key));}catch(error){clients.set(id,error instanceof OpenAIError?error:new OpenAIError('AI_SECRET_UNAVAILABLE',503,'当前模型密钥不可用'));}}
  return routeText(input,settings,(attempt,cooldown)=>recordAttempt(pool,attempt,cooldown),signal,(_model,id)=>{const client=clients.get(id);if(client instanceof OpenAIError)throw client;if(!client)throw new OpenAIError('AI_NOT_CONFIGURED',503,'当前模型尚未配置 Key');return client;},modelId,expectedModel,onModelSelected);
}
