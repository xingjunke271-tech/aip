import { characterInteractionSql } from '../../market/market-access.js';
import { randomUUID } from 'node:crypto';
import { activeChatConversationSql } from '../conversation/chat-conversation.js';
import { fileTypeFromBuffer } from 'file-type';
import type pg from 'pg';
import type { ClientChatVoiceState, MediaGenerationEstimate, ClientLocale } from '@aip/contracts';
import mediaTimeouts from '@aip/contracts/media-task-timeouts.json' with { type: 'json' };
import { decryptAIKey, encryptAIKey } from '../../ai/channels/ai-credentials.js';
import { readGeneratedAudio } from '../../ai/media/audio-resource.js';
import { estimateMediaDuration, generationEstimateSql } from '../../ai/media/generation-progress.js';
import { audioReferenceUrl } from '../../ai/media/image-reference.js';
import { readImageSettings,selectMediaModels } from '../../ai/media/image-settings.js';
import { OpenAIError } from '../../ai/providers/openai.js';
import { readAIWaitingCapacity } from '../../ai/tasks/task-capacity.js';
import { completeOwnedAITask, type ClaimedTask } from '../../ai/tasks/task-concurrency.js';
import { lockCommerceAccount } from '../../commerce/commerce-account.js';
import { createStorageRegistry, readResourceDomain, type ObjectStorage } from '../../file/storage.js';

export const CHAT_VOICE_CHANNEL = 'aip:chat:voice';
export const voiceUploadLimit = 5 * 1024 * 1024;
export const voiceTicketCost = 1;
const cloudVoicePrefix = 'chat/voice/';
const voiceExtensions: Record<string,string> = {
  'audio/webm':'webm','audio/ogg':'ogg','audio/opus':'opus','audio/mp4':'m4a','audio/x-m4a':'m4a',
  'audio/wav':'wav','audio/x-wav':'wav','audio/mpeg':'mp3','audio/flac':'flac',
};
const voiceTaskJoin = "left join ai_tasks voice_task on vm.status in ('pending','failed') and voice_task.id=vm.task_id";
const voiceGenerationSql = generationEstimateSql('voice_task');
export const chatVoiceJoin = `left join chat_voices vm on m.type='audio' and vm.id=m.id and vm.conversation_id=m.conversation_id ${voiceTaskJoin}`;

// 仅为使用新对象键且已就绪的云端语音生成 CDN 地址。
function playbackUrlSql(domainParameter: string) {
  return `case when vm.status='ready' and vm.provider in ('oss','r2') and vm.object_key like '${cloudVoicePrefix}%'
    and ${domainParameter}::text<>'' then ${domainParameter}::text || '/' || vm.object_key end`;
}

/** 为已经鉴权的聊天消息读取语音状态及直读地址。 */
export function chatVoiceSql(domainParameter: string) {
  return `case when vm.id is not null then jsonb_strip_nulls(jsonb_build_object(
    'generation',${voiceGenerationSql},'status',vm.status,'durationMs',vm.duration_ms,'cost',vm.cost,'playbackUrl',${playbackUrlSql(domainParameter)})) end`;
}

/** 根据已保存的云端语音对象键生成发送回执中的直读地址。 */
export function chatVoicePlaybackUrl(domain: string, provider: string | null, key: string | null) {
  return domain && (provider==='oss' || provider==='r2') && key?.startsWith(cloudVoicePrefix) ? `${domain}/${key}` : undefined;
}
export const chatVoiceTextSql = "case when m.type='audio' and m.role='assistant' and vm.status is distinct from 'ready' then '' else m.text end";
type StoredVoice = { provider: string; location: string; object_key: string; mime_type: string };
const roles = { 'zh-CN':'Chinese','zh-TW':'Chinese',en:'English',ja:'Japanese',ko:'Korean' } as const;
const sourceSql = `join characters c on c.id=v.character_id and c.status='published'
  and ${characterInteractionSql('v.user_id')}
  join uploaded_files f on f.id=(case when pg_input_is_valid(c.published_data->>'voiceFileId','uuid')
    then (c.published_data->>'voiceFileId')::uuid end) and f.status='ready' and f.deleted_at is null
    and f.provider in ('oss','r2') and f.mime_type like 'audio/%' and f.size<=10485760`;

/** 检查角色音色和语音模型能否交付真实语音。 */
export async function chatVoiceDeliveryReady(pool: pg.Pool, user:string, character:string) {
  if(!readResourceDomain())return false;
  const source=await pool.query(`select 1 from (values ($1::uuid,$2::uuid)) v(user_id,character_id) ${sourceSql}`,[user,character]);
  return source.rowCount===1 && (await readImageSettings(pool,'speech')).models.some(model=>model.enabled&&model.configured);
}

/** 识别浏览器上传的录音容器，统一为可回听的音频响应类型。 */
export async function recordingMime(body: Buffer, declared: string) {
  if(!body.length || body.length>voiceUploadLimit)return;
  const kind=await fileTypeFromBuffer(body).catch(()=>undefined);
  const mime=declared.split(';',1)[0]?.trim().toLowerCase();
  if(mime==='audio/webm' && kind?.ext==='webm')return mime;
  if(mime==='audio/ogg' && ['ogg','opus','oga'].includes(kind?.ext??''))return mime;
  if(mime==='audio/mp4' && ['mp4','m4a'].includes(kind?.ext??''))return mime;
  if(mime==='audio/wav' && kind?.ext==='wav')return mime;
}

/** 云端保存可直接播放的音频，本地保存加密录音。 */
export async function storeChatVoice(storage: ObjectStorage, id: string, body: Buffer, mime: string) {
  const cloud=storage.provider!=='local';
  const extension=voiceExtensions[mime];
  if (!extension) throw new Error('Unsupported voice format');
  const key=cloud?`${cloudVoicePrefix}${randomUUID()}.${extension}`:`chat/voice-private/${randomUUID()}.bin`;
  const content=cloud?body:Buffer.from(encryptAIKey(body.toString('base64'),`chat-voice:${id}`),'ascii');
  try{await storage.put(key,content,cloud?mime:'application/octet-stream');}
  catch(error){await storage.remove(key).catch(()=>undefined);throw error;}
  return key;
}

/** 校验账号、会话和消息可见时间后取回历史密文或本地录音。 */
export async function readChatVoiceContent(pool: pg.Pool, storage: ReturnType<typeof createStorageRegistry>, user: string, id: string) {
  const {rows:[record]}=await pool.query<StoredVoice>(`select vm.provider,vm.location,vm.object_key,vm.mime_type from chat_voices vm
    join chat_conversations v on v.id=vm.conversation_id join chat_messages m on m.id=vm.id and m.conversation_id=v.id
    where vm.id=$1 and v.user_id=$2 and vm.status='ready' and m.visible_at<=now()`,[id,user]);
  if(!record||record.object_key.startsWith(cloudVoicePrefix))return;
  const adapter=storage.adapters.get(record.provider);
  if(!adapter||adapter.location!==record.location)throw new Error('Voice storage unavailable');
  const encrypted=adapter.readPrivate?await adapter.readPrivate(record.object_key):(await adapter.read(record.object_key)).body;
  if(!encrypted)throw new Error('Voice recording unavailable');
  return {body:Buffer.from(decryptAIKey(encrypted.toString('ascii'),`chat-voice:${id}`),'base64'),mime:record.mime_type};
}

/** 读取当前账号指定语音卡片的交付状态，供 WebSocket 补齐。 */
export async function readChatVoiceStates(pool: pg.Pool, user: string, character: string, ids: string[], resourceDomain: string) {
  const {rows}=await pool.query<ClientChatVoiceState>(`select vm.id,vm.status,vm.duration_ms as "durationMs",vm.cost,${playbackUrlSql('$4')} as "playbackUrl",
    ${voiceGenerationSql} as generation,case when vm.status='ready' and m.role='assistant' then m.text end as text from chat_voices vm ${voiceTaskJoin}
    join chat_conversations v on v.id=vm.conversation_id join chat_messages m on m.id=vm.id and m.conversation_id=v.id
    where v.user_id=$1 and v.character_id=$2 and vm.id=any($3::uuid[]) and m.visible_at<=now()
      and ${activeChatConversationSql}`,[user,character,ids,resourceDomain]);
  return rows;
}

/** 在账号锁内预留心动券并提交指定语音卡片，重复解锁复用已有任务。 */
export async function queueChatVoice(pool: pg.Pool, user: string, id: string, language: ClientLocale) {
  const db=await pool.connect();
  try {
    await db.query('begin');
    await lockCommerceAccount(db,user);
    const queued = await enqueueChatVoice(db,user,id,language);
    await db.query('commit');
    return queued;
  } catch(error) { await db.query('rollback'); throw error; } finally { db.release(); }
}

/** 在已持有账号锁的事务内预留心动券并创建语音任务。 */
export async function enqueueChatVoice(db: pg.PoolClient, user: string, id: string, language: ClientLocale, automatic = false) {
  const resourceDomain=readResourceDomain();
  const {rows:[card]}=await db.query<{status:ClientChatVoiceState['status'];conversation_id:string;character_id:string;cost:number;duration_ms:number|null;text:string;reply_language:ClientLocale|null;file_id:string|null;playback_url:string|null;generation:MediaGenerationEstimate|null}>(`
    select vm.status,vm.conversation_id,v.character_id,vm.cost,vm.duration_ms,m.text,m.reply_language,${playbackUrlSql('$4')} as playback_url,
      ${voiceGenerationSql} as generation,(select f.id from chat_conversations v ${sourceSql} where v.id=vm.conversation_id) as file_id
    from chat_voices vm ${voiceTaskJoin} join chat_conversations v on v.id=vm.conversation_id
    join chat_messages m on m.id=vm.id and m.conversation_id=v.id and m.role='assistant' and ($3::boolean or m.visible_at<=now())
    where vm.id=$1 and v.user_id=$2 for update of vm`,[id,user,automatic,resourceDomain]);
  if(!card)throw new OpenAIError('voiceUnavailable',404,'当前语音不可用');
  if(card.status==='ready'||card.status==='pending'){
    const ready=card.status==='ready'?{text:card.text,durationMs:card.duration_ms??undefined,playbackUrl:card.playback_url??undefined}:{};
    return {state:{id,status:card.status,cost:card.cost,generation:card.generation,...ready},character:card.character_id};
  }
  if(!card.file_id||!resourceDomain)throw new OpenAIError('voiceUnavailable',409,'角色音色不可用');
  const mediaSettings=await readImageSettings(db,'speech');
  let model:typeof mediaSettings.models[number]|undefined;
  try { model=selectMediaModels(mediaSettings.models,undefined,undefined,mediaSettings.runtime)[0]; }
  catch(error){if(!(error instanceof OpenAIError)||error.code!=='AI_SELECTED_MODEL_UNAVAILABLE')throw error;}
  if(!model)throw new OpenAIError('voiceUnavailable',503,'语音模型不可用');
  await db.query("select pg_advisory_xact_lock(hashtextextended('ai-admission:speech',0))");
  if(!(await readAIWaitingCapacity(db,'speech')).ordinary)throw new OpenAIError('voiceUnavailable',429,'语音队列繁忙');
  const reserved=await db.query('update user_asset_balances set tickets=tickets-$2 where user_id=$1 and tickets>=$2',[user,card.cost]);
  if(reserved.rowCount!==1)throw new OpenAIError('photoTicketsLow',409,'心动券不足');
  const taskId=randomUUID();
  const input={id:taskId,voiceId:id,kind:'speech',modelId:model.id,expectedModel:model.model,audioFileId:card.file_id,prompt:card.text,language:roles[card.reply_language??language]??roles[language]};
  const estimatedDurationMs=await estimateMediaDuration(db,'speech',model.id,model.model);
  const {rows:[task]}=await db.query<{submittedAt:string}>(`insert into ai_tasks(id,kind,status,input,deadline_at,queue_scope,queue_priority,estimated_duration_ms) values($1,'client-voice','queued',$2,now()+$3::int*interval '1 minute','speech',10,$4)
    returning to_json(created_at) as "submittedAt"`,[taskId,JSON.stringify(input),mediaTimeouts.speech,estimatedDurationMs]);
  const changed=await db.query("update chat_voices set status='pending',task_id=$2 where id=$1 and conversation_id=$3 and status in ('locked','failed')",[id,taskId,card.conversation_id]);
  if(changed.rowCount!==1)throw new Error('Voice state changed');
  return {state:{id,status:'pending' as const,cost:card.cost,generation:{submittedAt:task!.submittedAt,estimatedDurationMs}},character:card.character_id,taskId};
}

/** 复核生成任务和绑定角色，再解析已发布的音色样本。 */
export async function readChatVoiceReference(pool: pg.Pool, task: string, voice: string, file: string) {
  const {rows:[source]}=await pool.query<{owner_admin_id:string}>(`select f.owner_admin_id from chat_voices vm
    join chat_conversations v on v.id=vm.conversation_id ${sourceSql} where vm.id=$1 and vm.task_id=$2 and vm.status='pending' and f.id=$3`,[voice,task,file]);
  if(!source)throw new OpenAIError('AI_REFERENCE_NOT_FOUND',404,'角色音色不可用');
  return audioReferenceUrl(pool,source.owner_admin_id,file);
}

/** 只有持有执行租约的 Worker 可以结算回听资源并完成语音任务。 */
export async function completeChatVoice(pool: pg.Pool, task: ClaimedTask, voice: string, source: string, signal: AbortSignal, result: unknown) {
  const {body,type,durationMs}=await readGeneratedAudio(source,signal);
  const storage=createStorageRegistry().active;
  const key=await storeChatVoice(storage,voice,body,type.mime);
  try {
    const db=await pool.connect();
    try {
      signal.throwIfAborted();
      await db.query('begin');
      if(!await completeOwnedAITask(db,task,result))throw new Error('Voice lease lost');
      const {rows:[audience]}=await db.query<{user_id:string;character_id:string}>(`update chat_voices vm set status='ready',duration_ms=$3,provider=$4,location=$5,object_key=$6,mime_type=$7
        from chat_conversations v where vm.id=$1 and vm.task_id=$2 and vm.status='pending' and v.id=vm.conversation_id
        returning v.user_id,v.character_id`,[voice,task.id,durationMs,storage.provider,storage.location,key,type.mime]);
      if(!audience)throw new Error('Voice settlement conflict');
      await db.query('commit');
      return [audience.user_id,audience.character_id,voice].join(':');
    }catch(error){await db.query('rollback').catch(()=>undefined);throw error;}finally{db.release();}
  }catch(error){
    const used=await pool.query('select 1 from chat_voices where id=$1 and object_key=$2',[voice,key]).catch(()=>null);
    if(used&&!used.rowCount)await storage.remove(key).catch(()=>undefined);
    throw error;
  }
}

/** 失败和超时后按账号锁退回预留心动券，每张卡片只结算一次。 */
export async function refundFailedChatVoices(pool: pg.Pool) {
  const {rows}=await pool.query<{id:string;user_id:string;character_id:string}>(`select vm.id,v.user_id,v.character_id from chat_voices vm
    join ai_tasks t on t.id=vm.task_id join chat_conversations v on v.id=vm.conversation_id
    where vm.status='pending' and t.status in ('failed','cancelled') limit 50`);
  const changes:{user:string;key:string}[]=[];
  for(const row of rows){
    const db=await pool.connect();
    try{
      await db.query('begin');
      await lockCommerceAccount(db,row.user_id);
      const {rows:[refund]}=await db.query<{cost:number}>(`update chat_voices vm set status='failed' from ai_tasks t
        where vm.id=$1 and vm.status='pending' and t.id=vm.task_id and t.status in ('failed','cancelled') returning vm.cost`,[row.id]);
      if(refund && (await db.query('update user_asset_balances set tickets=tickets+$2 where user_id=$1',[row.user_id,refund.cost])).rowCount!==1)throw new Error('Voice refund balance unavailable');
      await db.query('commit');
      if(refund)changes.push({user:row.user_id,key:[row.user_id,row.character_id,row.id].join(':')});
    }catch(error){await db.query('rollback');throw error;}finally{db.release();}
  }
  return {changes,more:rows.length===50};
}
