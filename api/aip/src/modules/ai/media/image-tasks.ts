import { imageReferenceUrl, audioReferenceUrl } from './image-reference.js';
import mediaTaskTimeoutMinutes from '@aip/contracts/media-task-timeouts.json' with { type: 'json' };
import { completeOwnedAITask, recordRunningAITaskModel, type ClaimedTask } from '../tasks/task-concurrency.js';
import { notifySubmittedTask } from '../tasks/task-notifications.js';
import type pg from 'pg';
import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import { AI_CHANNEL, AI_PREFIX } from '../text/ai-tasks.js';
import { createFRWIClient, mediaTaskSchema, type MediaTaskInput, frwiModels } from '../providers/frwi.js';
import { readImageSettings, selectMediaModels, imageConnection, recordImageExecution, type MediaScope } from './image-settings.js';
import { readAIWaitingCapacity } from '../tasks/task-capacity.js';
import { importGeneratedImage } from './image-resource.js';
import { importGeneratedVideo } from './video-resource.js';
import { importGeneratedAudio } from './audio-resource.js';
import { OpenAIError } from '../providers/openai.js';
import { mediaPollDelay } from './media-polling.js';
import { estimateMediaDuration } from './generation-progress.js';
import { CHAT_PHOTO_CHANNEL, chatPhotoTaskInput, completeChatPhoto, readChatPhotoReference } from '../../chat/photos/chat-photos.js';
import { CHAT_VOICE_CHANNEL,completeChatVoice,readChatVoiceReference } from '../../chat/voice/chat-voices.js';
import { fileResourcePath } from '../../file/storage.js';
import { z } from 'zod';

export const IMAGE_QUEUE = 'ai-image-v1';
export const IMAGE_EDIT_QUEUE = 'ai-image-edit-v1';
export const FRWI_WAKE_CHANNEL = 'aip:ai:frwi-wake';
export const MEDIA_WORKER_INTERRUPTED = Symbol('media-worker-interrupted');
const wakeups = new Map<string, () => void>();
const mediaCheckpoint = z.object({channelId:z.string().optional(),credentialVersion:z.number().optional(),previousAttempts:z.array(z.object({provider:z.literal('frwi'),channelId:z.string(),model:z.string(),status:z.literal('failed'),code:z.string(),elapsedMs:z.number(),upstreamRequest:z.unknown().optional(),upstreamResponse:z.unknown().optional()})).optional(),supplierUuid:z.string().min(1).max(100),model:z.string(),
  upstreamRequests:z.object({submission:z.unknown().optional(),result:z.unknown().optional()}).optional(),
  upstreamResponses:z.object({submission:z.unknown().optional(),result:z.unknown().optional()}).optional()});
// 创建媒体类型的唤醒通知队列，不在 BullMQ 保存业务任务。
export function createImageQueue(connection: Redis, scope:MediaScope='image') { return new Queue(scope==='speech'?'ai-speech-v1':scope==='video'?'ai-video-v1':scope==='image'?IMAGE_QUEUE:IMAGE_EDIT_QUEUE,{connection,prefix:AI_PREFIX,defaultJobOptions:{attempts:1,removeOnComplete:{age:86400,count:1000},removeOnFail:{age:604800,count:1000}}}); }
// 唤醒本实例正在等待的任务，回调只加速查询，不直接结算任务。
export function wakeImageTask(id: string) { wakeups.get(id)?.(); }
// 等待查询间隔、供应商通知或取消，结束后释放监听。
function waitForResult(id: string, signal: AbortSignal, delayMs: number) {
  return new Promise<void>((resolve,reject)=>{
    // 清理等待资源并结束本次等待。
    const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);wakeups.delete(id);signal.aborted?reject(signal.reason):resolve();};
    // 将取消信号传递给查询循环。
    const abort=()=>done();
    const timer=setTimeout(done,delayMs);wakeups.set(id,done);signal.addEventListener('abort',abort,{once:true});if(signal.aborted)done();
  });
}

// 将媒体任务以业务 ID 幂等落库，容量、归属和重复内容在同一事务内校验。
export async function submitImageTask(pool: pg.Pool, queue: ReturnType<typeof createImageQueue>, actor: string, task: MediaTaskInput, automatic = false) {
  const storedInput = automatic ? {...task, automatic:true} : task;
  const scope=task.kind;
  const db=await pool.connect();let existing=false;
  try {
    await db.query('begin');
    for(const key of [`ai-task:${task.id}`,`ai-actor:${actor}`,'ai-admission:'+scope])await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
    const previous=(await db.query('select admin_user_id,input=$2::jsonb as same from ai_tasks where id=$1',[task.id,JSON.stringify(storedInput)])).rows;
    if(previous.length>1||previous[0]&&(previous[0].admin_user_id!==actor||!previous[0].same))throw new OpenAIError('AI_TASK_CONFLICT',409,'任务标识已使用或内容不一致');
    existing=previous.length===1;
    if(!existing){
      const counts=(await db.query("select count(*) filter(where status in ('queued','running'))::int as pending,count(*) filter(where created_at>now()-interval '1 minute')::int as recent from ai_tasks where admin_user_id=$1 and deadline_at>now()",[actor])).rows[0];
      const waiting=await readAIWaitingCapacity(db,scope);
      if(counts.pending>=3||counts.recent>=10||!waiting[task.priority==='high'?'priority':'ordinary'])throw new OpenAIError('AI_QUEUE_FULL',429,'媒体任务队列已满或请求过于频繁');
      const estimate = scope!=='video' ? await estimateMediaDuration(db,scope,task.modelId,task.expectedModel) : null;
      await db.query("insert into ai_tasks(id,admin_user_id,kind,status,input,deadline_at,queue_scope,queue_priority,estimated_duration_ms) values($1,$2,$5,'queued',$3,now()+$6::int*interval '1 minute',$5,$4,$7)",
        [task.id,actor,JSON.stringify(storedInput),task.priority==='high'?1:10,scope,mediaTaskTimeoutMinutes[scope],estimate]);
    }
    await db.query('commit');
  }catch(error){await db.query('rollback');throw error;}finally{db.release();}
  await notifySubmittedTask(pool,queue,scope,task.id);
  return task.id;
}

// 恢复时复用已转存的素材，覆盖转存成功后、任务终态落库前退出的情况。
async function readSavedMedia(pool:pg.Pool,task:ClaimedTask,scope:MediaScope){
  const mime=scope==='speech'?'audio/':scope==='video'?'video/':'image/';
  const {rows:[file]}=await pool.query(`select id,provider,object_key,mime_type,size,width,height,duration_ms from uploaded_files
    where owner_admin_id=$1 and original_name like $2 and mime_type like $3 and tags @> '["AI生成"]'::jsonb
      and status='ready' and deleted_at is null order by created_at,id limit 1`,[task.admin_user_id,`FRWI-${task.id}.%`,mime+'%']);
  if(file)return {id:file.id,path:fileResourcePath(file),mimeType:file.mime_type,size:Number(file.size),width:file.width,height:file.height,durationMs:file.duration_ms};
}

// 对明确未受理的通道失败尝试下一模型，已有回执时仅续查并完成转存。
export async function processImageTask(row: ClaimedTask, pool: pg.Pool, redis: Pick<Redis,'publish'>, cancelSignal?: AbortSignal) {
  const {id}=row;
  const clientPhoto=row.kind==='client-photo';
  const clientVoice=row.kind==='client-voice';
  const scope:MediaScope=row.kind==='speech'||clientVoice?'speech':row.kind==='video'?'video':row.kind==='image-edit'||clientPhoto?'image-edit':'image';
  const saved=row.resuming?mediaCheckpoint.safeParse(row.result).data:undefined;
  const upstreamRequests: { submission?:unknown; result?:unknown } = saved?.upstreamRequests ?? {};
  const upstreamResponses: { submission?:unknown; result?:unknown } = saved?.upstreamResponses ?? {};let responsePhase:'submission'|'result'='submission';
  const started=performance.now()-(row.started_at?Math.max(0,Date.now()-row.started_at.getTime()):0);
  const previousAttempts:NonNullable<NonNullable<typeof saved>['previousAttempts']>=saved?.previousAttempts??[];
  let model=saved?.model;let supplierUuid=saved?.supplierUuid;let failed=false;let settled=false;let channelId:string|undefined;let channelCredentialVersion:number|undefined;let failureCode:string|undefined;
  let modelStarted=saved?started:undefined;let modelElapsedMs:number|undefined;let resourceStarted:number|undefined;
  const timeout=AbortSignal.timeout(Math.max(1,new Date(row.deadline_at).getTime()-Date.now()));
  const signal=cancelSignal?AbortSignal.any([cancelSignal,timeout]):timeout;
  try{
    if(row.resuming&&!saved)throw new OpenAIError('AI_RESPONSE_INCOMPLETE',502,'媒体任务缺少有效的供应商回执');
    let input=row.input;
    let voiceId:string|undefined;
    if(clientPhoto){
      const {photoId,selection,version,...media}=chatPhotoTaskInput.parse(input);
      input=media;
    }else if(clientVoice){
      const {voiceId:cardId,...media}=z.looseObject({voiceId:z.uuid()}).parse(input);
      voiceId=cardId;
      input=media;
    }
    const {automatic, ...payload}=z.looseObject({automatic:z.boolean().optional()}).parse(input);
    const task=mediaTaskSchema.parse(payload);
    let source:string|undefined;
    const referenceId=task.kind==='image-edit'?task.imageFileId:undefined;
    if(clientPhoto){
      if(!referenceId||task.id!==id)throw new Error('Invalid photo task');
      if(!saved)source=await readChatPhotoReference(pool,id,referenceId);
    }else if(voiceId){
      if(task.kind!=='speech'||!task.audioFileId||task.id!==id)throw new Error('Invalid voice task');
      if(!saved)source=await readChatVoiceReference(pool,id,voiceId,task.audioFileId);
    }else{
      const access=(await pool.query("select u.status,r.code,r.permissions from admin_users u left join admin_roles r on r.id in (select jsonb_array_elements_text(coalesce(u.role_ids,'[]'))::uuid) where u.id=$1",[row.admin_user_id])).rows;
      if(access[0]?.status!=='active'||!access.some(item=>item.code==='super_admin'||item.permissions?.includes('ai.manage')))throw new OpenAIError('AI_PERMISSION_REVOKED',403,'媒体任务执行权限已失效');
      if(((task.kind==='image-edit'||task.kind==='video')&&task.imageFileId||task.kind==='speech'&&task.audioFileId)&&!access.some(item=>item.code==='super_admin'||item.permissions?.includes('file.upload')))throw new OpenAIError('AI_REFERENCE_FORBIDDEN',403,'素材使用权限已失效');
      source=!saved&&(task.kind==='image-edit'||task.kind==='video')&&task.imageFileId?await imageReferenceUrl(pool,row.admin_user_id,task.imageFileId):undefined;
    }
    const settings=await readImageSettings(pool,scope);
    const resumeModel=saved && settings.models.find(m=>m.id===(saved.channelId??task.modelId) && m.model===saved.model);
    if(saved && !resumeModel)throw new OpenAIError('AI_SELECTED_MODEL_UNAVAILABLE',503,'原媒体通道已变更，无法查询回执');
    const auto=automatic || clientPhoto || clientVoice;
    const candidates=resumeModel?[resumeModel]:selectMediaModels(settings.models,auto?undefined:task.modelId,auto?undefined:task.expectedModel,settings.runtime);
    const connect=async(candidate:typeof candidates[number])=>{
      const connection=await imageConnection(pool,candidate,scope);
      return createFRWIClient(connection.key,connection.endpoint,fetch,
        body=>{upstreamResponses[responsePhase]=body;},
        body=>{upstreamRequests[responsePhase]=body;});
    };
    let client:ReturnType<typeof createFRWIClient> | undefined;
    const snapshot=()=>({provider:'frwi',model,channelId,credentialVersion:channelCredentialVersion,previousAttempts,supplierUuid,upstreamRequests,upstreamResponses});
    // 只有当前持有有效租约的处理器可以保存回执和查询状态。
    const saveSnapshot=async()=>{
      const stored=await pool.query("update ai_tasks set result=$2 where id=$1 and status='running' and lease_token=$3 and lease_until>clock_timestamp()",[id,JSON.stringify(snapshot()),row.lease_token]);
      return stored.rowCount===1;
    };
    if(resumeModel){channelId=resumeModel.id;channelCredentialVersion=saved?.credentialVersion??resumeModel.credentialVersion;model=resumeModel.model;client=await connect(resumeModel);}
    if(!supplierUuid){
      const submittedTask=(task.kind==='image-edit'||task.kind==='video')&&source?{...task,imageFileId:undefined,imageUrls:[source] as [string]}:task;
      const resolvedTask=task.kind==='speech'&&task.audioFileId?{...task,audioFileId:undefined,audioUrl:source??await audioReferenceUrl(pool,row.admin_user_id,task.audioFileId)}:submittedTask;
      const callback=task.kind==='speech'?undefined:process.env.FRWI_NOTIFY_URL?.trim();
      if(callback){const url=new URL(callback);if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw new OpenAIError('AI_CONFIG_INVALID',503,'FRWI_NOTIFY_URL 必须为公开 HTTPS 回调地址');}
      signal.throwIfAborted();
      for(const [index,candidate] of candidates.entries()){
        model=candidate.model;channelId=candidate.id;channelCredentialVersion=candidate.credentialVersion;
        modelStarted=performance.now();
        delete upstreamRequests.submission;
        delete upstreamResponses.submission;
        try {
          client=await connect(candidate);
          await recordRunningAITaskModel(pool,row,model);
          void redis.publish(AI_CHANNEL,id).catch(()=>undefined);
          signal.throwIfAborted();
          modelStarted=performance.now();
          const receipt=await client.submit(resolvedTask,callback,signal,model as typeof frwiModels[number]);
          supplierUuid=receipt.uuid;
          if(!await saveSnapshot())return;
          if(receipt.status===-1)throw new OpenAIError('AI_UPSTREAM_FAILED',502,'FRWI 未能执行媒体任务');
          break;
        } catch(error) {
          // 仅对确定未受理的通道故障换模型，回执未知时避免重复生成。
          if(supplierUuid || signal.aborted || index===candidates.length-1 || !(error instanceof OpenAIError) ||
             !['AI_AUTH_FAILED','AI_QUOTA_EXHAUSTED','AI_RATE_LIMITED','AI_SECRET_UNAVAILABLE','AI_NOT_CONFIGURED'].includes(error.code))throw error;
          previousAttempts.push({provider:'frwi',channelId,model,status:'failed',code:error.code,elapsedMs:Math.round(performance.now()-modelStarted),
            upstreamRequest:upstreamRequests.submission,upstreamResponse:upstreamResponses.submission});
          await recordImageExecution(pool,channelId,true,scope,error.code,channelCredentialVersion,model);
        }
      }
    }
    if(!client || !supplierUuid)throw new OpenAIError('AI_RESPONSE_INCOMPLETE',502,'缺少媒体任务回执');
    let pollIndex=saved?-1:0;
    for(;;){
      if(pollIndex>=0)await waitForResult(id,signal,mediaPollDelay(scope,pollIndex));
      pollIndex++;
      signal.throwIfAborted();
      const active=(await pool.query("select id from ai_tasks where id=$1 and status='running' and lease_token=$2 and deadline_at>now() and lease_until>now()",[id,row.lease_token])).rowCount;
      if(active!==1)return;
      let result: Awaited<ReturnType<typeof client.query>>;
      try{responsePhase='result';delete upstreamResponses.result;result=await client.query(id,supplierUuid,signal);if(!await saveSnapshot())return;}catch(error){if(error instanceof OpenAIError&&['AI_CONNECTION_FAILED','AI_UPSTREAM_FAILED','AI_RATE_LIMITED'].includes(error.code)){continue;}throw error;}
      if(result.status===-1)throw new OpenAIError('AI_UPSTREAM_FAILED',502,'FRWI 媒体生成失败，可凭任务编号排查');
      if(result.status===2){
        // 模型耗时截至确认供应商完成，转存另计，不混入模型执行时长。
        modelElapsedMs=Math.round(performance.now()-(modelStarted??started));resourceStarted=performance.now();
        if(clientPhoto&&referenceId){
          const change=await completeChatPhoto(pool,row,referenceId,result.out_data![0]!,signal,{provider:'frwi',model,channelId,supplierUuid,upstreamRequests,upstreamResponses,
            attempts:[...previousAttempts,{provider:'frwi',channelId,model,status:'completed',elapsedMs:modelElapsedMs,upstreamRequest:upstreamRequests,upstreamResponse:upstreamResponses}]});
          settled=true;
          void redis.publish(CHAT_PHOTO_CHANNEL,change).catch(()=>undefined);
          return;
        }
        if(voiceId){
          const change=await completeChatVoice(pool,row,voiceId,result.out_data![0]!,signal,{...snapshot(),attempts:[...previousAttempts,{provider:'frwi',channelId,model,status:'completed',elapsedMs:modelElapsedMs,upstreamRequest:upstreamRequests,upstreamResponse:upstreamResponses}]});
          settled=true;
          void redis.publish(CHAT_VOICE_CHANNEL,change).catch(()=>undefined);
          return;
        }
        // 媒体必须先保存到自有存储，读取实际尺寸和视频时长后才能完成任务。
        const existing=saved?await readSavedMedia(pool,row,scope):undefined;
        const resource=existing??(task.kind==='speech'?await importGeneratedAudio(pool,row.admin_user_id,id,result.out_data![0]!,signal):task.kind==='video'?await importGeneratedVideo(pool,row.admin_user_id,id,result.out_data![0]!,signal):await importGeneratedImage(pool,row.admin_user_id,id,result.out_data![0]!,signal));
        const elapsedMs=Math.round(performance.now()-started);
        settled=!!await completeOwnedAITask(pool,row,{...snapshot(),text:task.kind==='speech'?'音频已保存到素材库':task.kind==='video'?'视频已保存到素材库':'图片已保存到素材库',...(task.kind==='speech'?{audios:[resource]}:task.kind==='video'?{videos:[resource]}:{images:[resource]}),elapsedMs,resourceElapsedMs:Math.round(performance.now()-resourceStarted),usage:null,attempts:[...previousAttempts,{provider:'frwi',channelId,model,status:'completed',elapsedMs:modelElapsedMs,upstreamRequest:upstreamRequests,upstreamResponse:upstreamResponses}]});
        return;
      }
    }
  }catch(error){
    if(supplierUuid&&cancelSignal?.reason===MEDIA_WORKER_INTERRUPTED)return;
    failed=true;
    const safe=timeout.aborted?new OpenAIError('AI_TASK_TIMEOUT',504,'媒体任务超时，请凭任务编号核对供应商状态'):cancelSignal?.aborted?new OpenAIError('AI_CANCELLED',409,'任务已取消'):error instanceof OpenAIError?error:new OpenAIError('AI_TASK_FAILED',502,'媒体任务执行失败');
    failureCode=modelElapsedMs===undefined?safe.code:undefined;
    const updated=await pool.query("update ai_tasks set status='failed',error_code=$2,error_message=$3,result=$4,finished_at=now() where id=$1 and status='running' and lease_token=$5 and lease_until>clock_timestamp()",[id,safe.code,safe.message,JSON.stringify({provider:'frwi',model,channelId,credentialVersion:channelCredentialVersion,supplierUuid,upstreamRequests,upstreamResponses,...(resourceStarted!==undefined?{resourceElapsedMs:Math.round(performance.now()-resourceStarted)}:{}),attempts:modelStarted===undefined?previousAttempts:[...previousAttempts,{provider:'frwi',channelId,model,status:modelElapsedMs===undefined?'failed':'completed',...(modelElapsedMs===undefined?{code:safe.code}:{}),elapsedMs:modelElapsedMs??Math.round(performance.now()-modelStarted),upstreamRequest:upstreamRequests,upstreamResponse:upstreamResponses}]}),row.lease_token]);
    settled=updated.rowCount===1;
  }finally{if(channelId&&settled)await recordImageExecution(pool,channelId,failed,scope,failureCode,channelCredentialVersion,model).catch(()=>undefined);wakeups.delete(id);await redis.publish(AI_CHANNEL,id).catch(()=>undefined);}
}
