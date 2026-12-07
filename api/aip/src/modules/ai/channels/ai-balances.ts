import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { readModelSettings } from '../text/ai-service.js';
import { readImageSettings } from '../media/image-settings.js';
import { readAIKey } from './ai-credentials.js';
import { frwiEndpoint } from '../providers/frwi.js';
import { OpenAIError } from '../providers/openai.js';

type Provider = 'openai' | 'deepseek' | 'frwi';
type Amount = { currency: string; total: string; granted?: string; toppedUp?: string };
export type BalanceResult = { status: 'available' | 'unsupported' | 'unconfigured' | 'failed' | 'pending'; amounts: Amount[]; checkedAt: string|null; message?: string };
const decimal = z.union([z.string().regex(/^-?\d+(\.\d+)?$/), z.number().finite()]).transform(String);
const deepseekBalance = z.object({ is_available: z.boolean(), balance_infos: z.array(z.object({ currency: z.enum(['CNY','USD']), total_balance: decimal, granted_balance: decimal, topped_up_balance: decimal })).min(1).max(2) });
const frwiBalance = z.union([z.object({ success: z.literal(true), data: z.object({ creditsRemaining: decimal, creditsTotal: decimal.optional(), creditsUsed: decimal.optional() }) }),z.object({ balance: decimal }),z.object({ data: z.object({ balance: decimal }) })]);

// 读取供应商明确提供的余额字段，不将消费金额或任务积分冒充余额。
export async function queryProviderBalance(provider: Exclude<Provider,'openai'>, key: string, transport: typeof fetch = fetch): Promise<BalanceResult> {
  const checkedAt = new Date().toISOString();
  const endpoint = provider === 'deepseek' ? 'https://api.deepseek.com/user/balance' : `${frwiEndpoint()}/api/public/frwapi/v1/balance`;
  let response: Response;
  try { response = await transport(endpoint, { headers: provider === 'deepseek' ? { Authorization: `Bearer ${key}` } : { 'X-Api-Key': key }, signal: AbortSignal.timeout(5000), redirect: 'error' }); }
  catch { throw new OpenAIError('AI_BALANCE_UNAVAILABLE',502,'余额查询连接失败或超时'); }
  if(!response.ok){await response.body?.cancel();throw new OpenAIError('AI_BALANCE_UNAVAILABLE',502,response.status===401||response.status===403?'余额查询鉴权失败，请检查当前模型 Key':response.status===429?'余额查询过于频繁，请稍后再试':'供应商暂时无法查询余额');}
  if(!response.body)throw new OpenAIError('AI_BALANCE_INVALID',502,'供应商未返回余额');
  const reader=response.body.getReader();const chunks:Uint8Array[]=[];let bytes=0;let body:unknown;
  try {for(;;){const value=await reader.read();if(value.done)break;bytes+=value.value.length;if(bytes>32768)throw new Error('too large');chunks.push(value.value);}body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}
  catch {await reader.cancel().catch(()=>undefined);throw new OpenAIError('AI_BALANCE_INVALID',502,'供应商余额返回格式无效');}
  if(provider==='deepseek'){
    const value=deepseekBalance.safeParse(body);
    if(!value.success)throw new OpenAIError('AI_BALANCE_INVALID',502,'DeepSeek 余额返回格式无效');
    return {status:'available',checkedAt,amounts:value.data.balance_infos.map(item=>({currency:item.currency,total:item.total_balance,granted:item.granted_balance,toppedUp:item.topped_up_balance})),...(!value.data.is_available?{message:'账户余额暂不可用于调用'}:{})};
  }
  const value=frwiBalance.safeParse(body);
  if(!value.success)throw new OpenAIError('AI_BALANCE_INVALID',502,'FRWI 返回余额格式待适配');
  return {status:'available',checkedAt,amounts:[{currency:'POINTS',total:'balance' in value.data?value.data.balance:'creditsRemaining' in value.data.data?value.data.data.creditsRemaining:value.data.data.balance}]};
}

export const BALANCE_REFRESH_MS=4*60*60*1000;
export const balanceKinds=['chat','image','image-edit','video','speech'] as const;
type BalanceKind=typeof balanceKinds[number];
type ModelBalance=BalanceResult&{id:string;provider:Provider};
const dependenciesDefault={readKey:readAIKey,query:queryProviderBalance};
// 读取目标类型当前保存的模型通道，不解密密钥或访问供应商。
async function balanceModels(pool:pg.Pool,kind:BalanceKind){return (kind==='chat'?await readModelSettings(pool):await readImageSettings(pool,kind)).models;}
// 返回尚未查询的余额状态，不把未查询显示成查询失败或零余额。
function pendingBalance(message='尚未查询余额，等待定时更新或手动刷新'):BalanceResult{return {status:'pending',amounts:[],checkedAt:null,message};}
// 只读取数据库余额缓存，进入页面不会触发供应商查询。
export async function readModelBalances(pool:pg.Pool,kind:BalanceKind):Promise<ModelBalance[]>{return readCachedModelBalances(pool,await balanceModels(pool,kind));}
// 读取已加载模型对应的余额缓存，配置响应复用，避免额外页面请求。
export async function readCachedModelBalances(pool:pg.Pool,models:{id?:string;model:string;provider?:string;configured?:boolean}[]):Promise<ModelBalance[]>{
  const ids=models.filter(model=>model.provider==='deepseek').map(model=>'deepseek:'+(model.id??model.model));
  const [connections,shared]=await Promise.all([ids.length?pool.query('select id,balance_result from ai_connections where id=any($1::text[])',[ids]):Promise.resolve({rows:[]}),models.some(model=>model.provider==='frwi')?pool.query("select result from ai_provider_balances where provider='frwi'"):Promise.resolve({rows:[]})]);
  const byId=new Map(connections.rows.map(row=>[row.id,row.balance_result as BalanceResult|null]));const frwi=shared.rows.length===1?shared.rows[0].result as BalanceResult|null:null;
  return models.map(model=>{const provider=(model.provider??'openai') as Provider;const id=model.id??model.model;if(provider==='openai')return {id,provider,status:'unsupported',amounts:[],checkedAt:null,message:'官方未提供公开余额接口，请在 OpenAI 账单页面查看'};if(provider==='frwi')return {id,provider,...(frwi??pendingBalance('FRWI 共用厂商余额，等待定时更新或手动刷新'))};if(!model.configured)return {id,provider,status:'unconfigured',amounts:[],checkedAt:null,message:'请先保存当前模型 Key'};return {id,provider,...(byId.get(provider+':'+id)??pendingBalance())};});
}
// FRWI 以厂商为单位领取刷新名额，图片和视频共用一份缓存与刷新计划。
async function refreshFRWIBalance(pool:pg.Pool,force:boolean,dependencies=dependenciesDefault){
  const candidates=(await Promise.all(balanceKinds.map(kind=>balanceModels(pool,kind)))).flat().filter(model=>model.provider==='frwi'&&model.configured).sort((a,b)=>Number(b.enabled)-Number(a.enabled)||(a.id??a.model).localeCompare(b.id??b.model));
  const model=candidates[0];if(!model)return;
  const token=randomUUID();const claimed=await pool.query("update ai_provider_balances set lease_token=$1,lease_until=now()+interval '2 minutes' where provider='frwi' and (lease_until is null or lease_until<now()) and ($2::boolean or next_refresh_at is null or next_refresh_at<=now()) returning provider",[token,force]);if(claimed.rows.length!==1)return;
  let result:BalanceResult;try{const key=await dependencies.readKey(pool,model.id??model.model,'frwi');result=await dependencies.query('frwi',key);}catch(error){result={status:'failed',amounts:[],checkedAt:new Date().toISOString(),message:error instanceof OpenAIError?error.message:'FRWI 余额查询暂不可用'};}
  await pool.query("update ai_provider_balances set result=$1::jsonb,next_refresh_at=now()+interval '4 hours',lease_token=null,lease_until=null,updated_at=now() where provider='frwi' and lease_token=$2",[JSON.stringify(result),token]);
}
// 领取到期或手动刷新的余额查询，租约防止多容器重复查询，密钥版本阻止旧结果覆盖。
export async function refreshModelBalances(pool:pg.Pool,kind:BalanceKind,force=false,dependencies=dependenciesDefault):Promise<ModelBalance[]>{
  const models=await balanceModels(pool,kind);const requests=new Map<string,Promise<BalanceResult>>();
  if(models.some(model=>model.provider==='frwi'))await refreshFRWIBalance(pool,force,dependencies);
  await Promise.all(models.map(async model=>{
    const provider=(model.provider??'openai') as Provider;if(provider==='openai'||provider==='frwi'||!model.configured)return;
    const id=model.id??model.model;const connectionId=provider+':'+id;const token=randomUUID();const version=model.credentialVersion;
    const claimed=await pool.query("update ai_connections set balance_lease_token=$1,balance_lease_until=now()+interval '2 minutes' where id=$2 and version=$3 and (balance_lease_until is null or balance_lease_until<now()) and ($4::boolean or balance_next_refresh_at is null or balance_next_refresh_at<=now()) returning id",[token,connectionId,version,force]);if(claimed.rows.length!==1)return;
    let result:BalanceResult;
    try{const key=await dependencies.readKey(pool,id,provider);const fingerprint=createHash('sha256').update(provider+':'+key).digest('hex');let request=requests.get(fingerprint);if(!request){request=dependencies.query(provider,key);requests.set(fingerprint,request);}result=await request;}catch(error){result={status:'failed',amounts:[],checkedAt:new Date().toISOString(),message:error instanceof OpenAIError?error.message:'余额查询暂不可用'};}
    await pool.query("update ai_connections set balance_result=$1::jsonb,balance_next_refresh_at=now()+interval '4 hours',balance_lease_token=null,balance_lease_until=null where id=$2 and version=$3 and balance_lease_token=$4",[JSON.stringify(result),connectionId,version,token]);
  }));return readModelBalances(pool,kind);
}
// 返回已配置通道的下一次到期时间，崩溃遗留的租约到期后可继续查询。
export async function nextBalanceRefresh(pool:pg.Pool){
  const ids=new Set<string>();let hasFRWI=false;
  for(const kind of balanceKinds)for(const model of await balanceModels(pool,kind)){const provider=model.provider??'openai';if(!model.configured)continue;if(provider==='frwi')hasFRWI=true;else if(provider==='deepseek')ids.add(provider+':'+(model.id??model.model));}
  const times:number[]=[];
  if(ids.size){const rows=(await pool.query("select min(greatest(coalesce(balance_next_refresh_at,now()),coalesce(balance_lease_until,now()))) as next from ai_connections where id=any($1::text[])",[[...ids]])).rows;if(rows[0]?.next)times.push(new Date(rows[0].next).getTime());}
  if(hasFRWI){const rows=(await pool.query("select greatest(coalesce(next_refresh_at,now()),coalesce(lease_until,now())) as next from ai_provider_balances where provider='frwi'")).rows;if(rows.length===1&&rows[0]?.next)times.push(new Date(rows[0].next).getTime());}
  return times.length?Math.min(...times):Date.now()+BALANCE_REFRESH_MS;
}
// 注册缓存读取与显式刷新接口，读取和调用供应商严格分离。
export function registerBalanceRoutes(app:FastifyInstance,pool:pg.Pool,dependencies=dependenciesDefault){
  const schema=z.object({kind:z.enum(balanceKinds).default('chat')}).strict();
  app.get('/ai/balances',{config:{permission:'ai.manage'}},async(request,reply)=>{const query=schema.safeParse(request.query);if(!query.success)return reply.code(400).send({error:{code:'AI_INPUT_INVALID',message:'模型类型无效'}});reply.header('Cache-Control','private, no-store');return {data:await readModelBalances(pool,query.data.kind)};});
  app.post('/ai/balances/refresh',{bodyLimit:1024,config:{permission:'ai.manage'}},async(request,reply)=>{const body=schema.safeParse(request.body);if(!body.success)return reply.code(400).send({error:{code:'AI_INPUT_INVALID',message:'模型类型无效'}});reply.header('Cache-Control','private, no-store');return {data:await refreshModelBalances(pool,body.data.kind,true,dependencies)};});
}
