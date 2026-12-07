import { modelCandidates } from '../channels/model-routing.js';
import type pg from 'pg';
import { z } from 'zod';
import { defaultLimits, modelIdSchema } from '../text/ai-service.js';
import { aiConnectionStatus, readAIKey, writeAIKey } from '../channels/ai-credentials.js';
import { frwiEndpoint, frwiModels } from '../providers/frwi.js';
import { OpenAIError } from '../providers/openai.js';

const limits = z.object({ concurrency: z.number().int().min(1).max(20), extraConcurrency: z.number().int().min(0).max(20), capacity: z.number().int().min(1).max(1000), priorityCapacity: z.number().int().min(0).max(1000) }).strict();
const baseImageSettingsSchema = z.object({ version: z.number().int().nonnegative(), limits, models: z.array(z.object({ id: modelIdSchema, provider: z.literal('frwi'), model: z.enum(frwiModels), enabled: z.boolean(), priorityOnly:z.boolean().optional(), endpoint: z.string().max(500).default(''), key: z.string().trim().min(1).max(503).regex(/^[\x21-\x7e]+$/).optional(), credentialVersion: z.number().int().nonnegative().optional() }).strict()).min(1).max(10).refine(models=>new Set(models.map(model=>model.id)).size===models.length).refine(models => models.some(model => model.enabled && !model.priorityOnly)) }).strict();

export type MediaScope='image'|'image-edit'|'video'|'speech';
type MediaRuntime = Record<string,{executions?:number;failures?:number;unavailableUntil?:number;blocked?:boolean;code?:string}>;
export const imageSettingsSchema=baseImageSettingsSchema.refine(value=>value.models.every(model=>['ponyxlv2','titan-text2image','frwi-realistic'].includes(model.model)));
export const speechSettingsSchema=baseImageSettingsSchema.refine(value=>value.models.every(model=>['voxcpm','qwen3-tts'].includes(model.model)));
export const videoSettingsSchema=baseImageSettingsSchema.refine(value=>value.models.every(model=>model.model==='ltx2.3-i2v'));
export const imageEditSettingsSchema=baseImageSettingsSchema.refine(value=>value.models.every(model=>model.model==='qwen-image21-edit'));

// 读取媒体配置和独立密钥状态，不返回凭据密文。
export async function readImageSettings(pool: pg.Pool | pg.PoolClient, scope:MediaScope='image') {
  const rows = (await pool.query('select * from ai_settings where id=$1',[scope])).rows;
  if (rows.length > 1) throw new OpenAIError('AI_CONFIG_INVALID', 503, '媒体模型配置异常');
  const row = rows[0];
  const models = row?.models as { id: string; provider: 'frwi'; model: string; enabled: boolean; priorityOnly?: boolean; endpoint?: string }[] | undefined;
  return { version: row?.version ?? 0, limits: row?.limits ?? { ...defaultLimits, extraConcurrency: 5 }, runtime: (row?.runtime ?? {}) as MediaRuntime, models: await Promise.all((models ?? []).map(async model => ({ ...model, ...await aiConnectionStatus(pool, model.id, 'frwi') }))) };
}

// 在媒体配置锁内保存模型及独立 Key，版本冲突时回滚整个操作。
export async function saveImageSettings(pool: pg.Pool, actor: string, draft: z.infer<typeof baseImageSettingsSchema>, scope:MediaScope='image') {
  if(!(scope==='speech'?speechSettingsSchema:scope==='video'?videoSettingsSchema:scope==='image'?imageSettingsSchema:imageEditSettingsSchema).safeParse(draft).success)throw new OpenAIError('AI_INPUT_INVALID',400,'模型与文生图／图生图／图生视频类型不匹配');
  const endpoint = frwiEndpoint();
  if (draft.models.some(model => model.endpoint && model.endpoint.replace(/\/$/, '') !== endpoint)) throw new OpenAIError('AI_INPUT_INVALID', 400, '接口地址须与服务端 FRWI_API_BASE_URL 一致');
  const db = await pool.connect();
  try {
    await db.query('begin');
    await db.query("select pg_advisory_xact_lock(hashtextextended('ai-image-channels',0))");
    await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['ai-settings:'+scope]);
    const others=(await db.query("select models from ai_settings where id in ('image','image-edit','video','speech') and id<>$1",[scope])).rows;
    if(others.some(other=>other.models?.some((model:{id:string})=>draft.models.some(item=>item.id===model.id))))throw new OpenAIError('AI_MODEL_ID_CONFLICT',409,'不同类型须使用独立模型通道');
    const rows = (await db.query('select version,models,runtime from ai_settings where id=$1',[scope])).rows;
    if (rows.length > 1 || (rows[0]?.version ?? 0) !== draft.version) throw new OpenAIError('AI_VERSION_CONFLICT', 409, '媒体模型配置已更新，请刷新后重试');
    const updatedKeys=new Set(draft.models.filter(model=>model.key).map(model=>model.id));
    for (const model of draft.models) {
      if (model.key) await writeAIKey(db, actor, model.key, model.credentialVersion ?? 0, model.id, 'frwi');
      if (!(await aiConnectionStatus(db, model.id, 'frwi')).configured) throw new OpenAIError('AI_KEY_REQUIRED', 400, '请填写当前媒体模型 Key');
    }
    const models = draft.models.map(({ id, provider, model, enabled, priorityOnly }) => ({ id, provider, model, enabled, priorityOnly:priorityOnly===true, endpoint }));
    const runtime:MediaRuntime={};
    for(const model of models){
      const previous=rows[0]?.models?.find((item:{id:string})=>item.id===model.id);
      const state=rows[0]?.runtime?.[model.id];
      if(previous?.model===model.model&&state){
        runtime[model.id]=previous.enabled===model.enabled&&!updatedKeys.has(model.id)
          ? state
          : {executions:state.executions??0,failures:state.failures??0,blocked:false,unavailableUntil:0};
      }
    }
    await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['ai-admission:'+scope]);
    if (rows.length) await db.query("update ai_settings set models=$1,limits=$2,runtime=$4,version=version+1,updated_at=now() where id=$3", [JSON.stringify(models), JSON.stringify(draft.limits),scope,JSON.stringify(runtime)]);
    else await db.query("insert into ai_settings(id,models,limits,runtime,version) values($3,$1,$2,$4,1)", [JSON.stringify(models), JSON.stringify(draft.limits),scope,JSON.stringify(runtime)]);
    await db.query("insert into admin_audit_logs(admin_user_id,action,target_id) values($1,'ai.settings.save',$2)", [actor,scope]);
    await db.query('commit');
  } catch (error) { await db.query('rollback'); throw error; } finally { db.release(); }
  return readImageSettings(pool,scope);
}

type MediaModel = Awaited<ReturnType<typeof readImageSettings>>['models'][number];

// 按显式选择和通道故障状态生成媒体候选顺序。
export function selectMediaModels(models: MediaModel[], modelId?: string, expectedModel?: string, runtime:MediaRuntime={}) {
  const selected = models.find(item => item.id === modelId);
  if (modelId && (!selected || expectedModel && selected.model !== expectedModel)) throw new OpenAIError('AI_SELECTED_MODEL_UNAVAILABLE', 503, '指定媒体模型配置已改变');
  if (selected && !selected.enabled) throw new OpenAIError('AI_SELECTED_MODEL_UNAVAILABLE', 503, '指定媒体模型已停用');
  const candidates = modelCandidates(models, selected, item => {
    const state=runtime[item.id];
    return item.enabled && item.configured && (state?.code==='AI_QUOTA_EXHAUSTED'||!state?.blocked&&(state?.unavailableUntil??0)<=Date.now());
  });
  if (!candidates.length) throw new OpenAIError('AI_SELECTED_MODEL_UNAVAILABLE', 503, '没有可用的媒体模型');
  return candidates;
}

// 读取本次供应商调用所用通道和密钥。
export async function imageConnection(pool: pg.Pool, model: MediaModel, scope:MediaScope) {
  if((scope==='speech')!==(['voxcpm','qwen3-tts'].includes(model.model))||(scope==='video')!==(model.model==='ltx2.3-i2v')||(scope==='image-edit')!==(model.model==='qwen-image21-edit'))throw new OpenAIError('AI_MODEL_KIND_INVALID',503,'媒体模型类型不匹配');
  if (model.provider !== 'frwi' || !frwiModels.includes(model.model as typeof frwiModels[number])) throw new OpenAIError('AI_CONFIG_INVALID', 503, '媒体模型配置不受支持');
  const endpoint = frwiEndpoint();
  if (model.endpoint && model.endpoint !== endpoint) throw new OpenAIError('AI_CONFIG_INVALID', 503, 'FRWI 地址已改变，请重新保存模型配置');
  return { model, endpoint, key: await readAIKey(pool, model.id, 'frwi') };
}

// 记录媒体通道执行次数与故障状态，忽略旧模型或旧密钥的迟到结果。
export async function recordImageExecution(pool: pg.Pool, id: string, failed: boolean, scope:MediaScope='image', code?:string, credentialVersion?:number, modelName?:string) {
  const db=await pool.connect();
  try {
    await db.query('begin');await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['ai-settings:'+scope]);
    const row=(await db.query('select models,runtime from ai_settings where id=$1',[scope])).rows[0];
    const activeModel=row?.models?.find((model:{id:string})=>model.id===id);
    if(activeModel){
      const credential=(await db.query('select version from ai_connections where id=$1',['frwi:'+id])).rows[0];
      if(credentialVersion!==undefined&&credential?.version===credentialVersion&&activeModel.model===modelName){
        const runtime:MediaRuntime=row.runtime??{};const old=runtime[id]??{};
        const blocked=['AI_AUTH_FAILED','AI_MODEL_FORBIDDEN','AI_MODEL_NOT_FOUND','AI_SECRET_UNAVAILABLE','AI_NOT_CONFIGURED'].includes(code??'');
        const cooling=['AI_RATE_LIMITED','AI_CONNECTION_FAILED','AI_UPSTREAM_FAILED','AI_TIMEOUT'].includes(code??'');
        runtime[id]={...old,executions:(old.executions??0)+1,failures:(old.failures??0)+(failed?1:0),
          blocked,unavailableUntil:cooling?Date.now()+600000:0,code};
        await db.query("update ai_settings set runtime=$1 where id=$2",[JSON.stringify(runtime),scope]);
      }
    }
    await db.query('commit');
  }catch(error){await db.query('rollback');throw error;}finally{db.release();}
}
