import { imageReferenceUrl, audioReferenceUrl } from './media/image-reference.js';
import { notifyAITasks } from './tasks/task-notifications.js';
import { registerBalanceRoutes, readCachedModelBalances } from './channels/ai-balances.js';
import { createImageQueue, submitImageTask } from './media/image-tasks.js';
import { mediaTaskSchema } from './providers/frwi.js';
import { readImageSettings, saveImageSettings, imageSettingsSchema, imageEditSettingsSchema, videoSettingsSchema, speechSettingsSchema, selectMediaModels, type MediaScope } from './media/image-settings.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { textProviders } from './providers/text-providers.js';
import { OpenAIError } from './providers/openai.js';
import { readModelSettings, saveModelSettings, modelSettingsSchema,supportedModels,selectTextModels } from './text/ai-service.js';
import { AI_CHANNEL, createAIQueue, isCharacterTextTask, isRetiredChatTask, taskSchema, submitAITask, readAITask } from './text/ai-tasks.js';
import { aiTaskPrioritySql, readAIQueueStats } from './tasks/task-capacity.js';
import { createQueueConnection } from '../../infrastructure/queue.js';
import mediaTaskTimeoutMinutes from '@aip/contracts/media-task-timeouts.json' with { type: 'json' };
import { createStorageRegistry } from '../file/storage.js';
import { readStoredChatPhoto } from '../chat/photos/chat-photos.js';

// 客户端文本任务的诊断范围按现有权限区分，列表只返回模型执行指标。
const clientTaskScope = "(admin_user_id is null and kind in ('client-chat','chat-opening','chat-summary') and queue_scope='chat')";
const taskMetrics = `jsonb_build_object(
  'model',result->'model','expectedModel',input->'expectedModel','usage',result->'usage','attempts',coalesce(
    (select jsonb_agg(jsonb_build_object('channelId',item->'channelId','provider',item->'provider','model',item->'model','status',item->'status','code',item->'code','elapsedMs',item->'elapsedMs','usage',item->'usage') order by ord)
     from jsonb_array_elements(case when jsonb_typeof(result->'attempts')='array' then result->'attempts' else '[]'::jsonb end)
       with ordinality as a(item,ord)), '[]'::jsonb))`;
const taskPhotoJoin = `left join chat_photos p on p.id=case when t.kind='client-photo' then (t.input->>'photoId')::uuid end
  and p.task_id=t.id and p.status='ready'`;

// 注册后台模型配置和任务排查接口，取消和重新入队仍校验任务提交人。
export function registerAIRoutes(app: FastifyInstance, pool: pg.Pool, storage?:ReturnType<typeof createStorageRegistry>) {
  registerBalanceRoutes(app,pool);
  let queue: ReturnType<typeof createAIQueue> | undefined;
  const imageQueues:Partial<Record<MediaScope,ReturnType<typeof createImageQueue>>>={};
  // 图片任务使用独立队列，复用当前连接但不占用文本任务并发。
  function images(scope:MediaScope='image') { taskQueue(); return imageQueues[scope] ??= createImageQueue(connection!,scope); }
  let connection: ReturnType<typeof createQueueConnection> | undefined;
  const subscriptions = new Set<ReturnType<typeof createQueueConnection>>();
  // 首次提交任务时连接队列，避免未使用 AI 的后台页面建立额外连接。
  function taskQueue() {
    connection ??= createQueueConnection(process.env.QUEUE_REDIS_URL ?? 'redis://:aip_local_only@127.0.0.1:6380', 'producer');
    queue ??= createAIQueue(connection); return queue;
  }
  // 读取入口鉴权后提供的后台身份。
  function actor(request: FastifyRequest) { return (request as FastifyRequest & { admin: { id: string; superAdmin: boolean; permissions: string[] } }).admin; }
  // 输出可公开的模型错误，不暴露供应商原文。
  function failure(error: unknown, request: FastifyRequest, reply: import('fastify').FastifyReply) {
    if (!(error instanceof OpenAIError)) throw error;
    return reply.code(error.statusCode).send({ error: { code: error.code, message: error.message }, requestId: request.id });
  }
  app.addHook('onClose', async () => { for (const sub of subscriptions) sub.disconnect(); await queue?.close(); await Promise.all(Object.values(imageQueues).map(queue=>queue.close())); connection?.disconnect(); });
  for(const scope of ['image','image-edit','video','speech'] as const){
    const path=scope==='speech'?'/ai/speech':scope==='video'?'/ai/videos':scope==='image'?'/ai/images':'/ai/image-edits';
    app.get(path,{config:{permission:'ai.manage'}},async(_request,reply)=>{
      reply.header('Cache-Control','private, no-store');
      const queue=await readAIQueueStats(pool,scope);
      const settings=await readImageSettings(pool,scope);return {data:{...settings,queue,balances:await readCachedModelBalances(pool,settings.models)}};
    });
    app.post(path+'/settings',{bodyLimit:16384,config:{permission:'ai.manage'}},async(request,reply)=>{
      const parsed=(scope==='speech'?speechSettingsSchema:scope==='video'?videoSettingsSchema:scope==='image'?imageSettingsSchema:imageEditSettingsSchema).safeParse(request.body);
      if(!parsed.success)return reply.code(400).send({error:{code:'AI_INPUT_INVALID',message:'请选择当前类型支持的 FRWI 模型并填写独立 Key'}});
      try{const data=await saveImageSettings(pool,actor(request).id,parsed.data,scope);let queueApplied=true;try{await notifyAITasks(images(scope),scope);}catch{queueApplied=false;}return {data,queueApplied};}catch(error){return failure(error,request,reply);}
    });
  }
  app.get('/ai/settings', { config: { permission: 'ai.manage' } }, async (_request,reply) => {
    reply.header('Cache-Control','private, no-store');
    const queue=await readAIQueueStats(pool,'chat');
    const settings=await readModelSettings(pool);
    return { data: { provider:'multi',providers:textProviders,supportedModels,...settings,queue,balances:await readCachedModelBalances(pool,settings.models) } };
  });
  app.post('/ai/settings', {bodyLimit:16384,config: { permission: 'ai.manage' } }, async (request, reply) => {
    const parsed = modelSettingsSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: { code: 'AI_INPUT_INVALID', message: '供应商与模型必须匹配，主模型须启用且通道不能重复' }, requestId: request.id });
    try { const result=await saveModelSettings(pool, actor(request).id, parsed.data);let queueApplied=true;try{const queue=taskQueue();await notifyAITasks(queue,'chat');}catch{queueApplied=false;request.log.warn({event:'ai_wake_failed',requestId:request.id});}return { data:result,queueApplied }; } catch (error) { return failure(error, request, reply); }
  });
  app.post('/ai/reset', { config: { permission: 'ai.manage' } }, async (request, reply) => {
    if (!z.object({}).strict().safeParse(request.body).success) return reply.code(400).send({ error: { message: '参数无效' } });
    try { const data=await saveModelSettings(pool,actor(request).id);await notifyAITasks(taskQueue(),'chat').catch(()=>undefined);return {data}; } catch (error) { return failure(error, request, reply); }
  });
  app.post('/ai/tasks', { bodyLimit: 128 * 1024, config: { permission: 'ai.manage' } }, async (request, reply) => {
    if (isRetiredChatTask((request.body as {kind?:unknown}|null)?.kind)) {
      return failure(new OpenAIError('AI_TEST_KIND_RETIRED',409,'旧版对话测试已下线，请新建测试'),request,reply);
    }
    if (['image','image-edit','video','speech'].includes(String((request.body as {kind?:unknown}|null)?.kind))) {
      const image=mediaTaskSchema.safeParse(request.body);
      if(!image.success)return reply.code(400).send({error:{code:'AI_INPUT_INVALID',message:'任务参数无效，请检查文本、参考素材及媒体参数'}});
      try {
        const admin=actor(request);
        if((image.data.kind==='image-edit'||image.data.kind==='video')&&image.data.imageFileId){
          if(!admin.superAdmin&&!admin.permissions.includes('file.upload'))throw new OpenAIError('AI_REFERENCE_FORBIDDEN',403,'没有素材使用权限');
          await imageReferenceUrl(pool,admin.id,image.data.imageFileId);
        }
        if(image.data.kind==='speech'&&image.data.audioFileId){
          if(!admin.superAdmin&&!admin.permissions.includes('file.upload'))throw new OpenAIError('AI_REFERENCE_FORBIDDEN',403,'没有素材使用权限');
          await audioReferenceUrl(pool,admin.id,image.data.audioFileId);
        }
        const settings=await readImageSettings(pool,image.data.kind);
        const [first]=selectMediaModels(settings.models,image.data.modelId,image.data.expectedModel,settings.runtime);
        const selected=image.data.modelId?settings.models.find(model=>model.id===image.data.modelId)!:first!;
        const task=mediaTaskSchema.parse({...image.data,modelId:selected.id,expectedModel:selected.model});
        const id=await submitImageTask(pool,images(task.kind),admin.id,task,!image.data.modelId);
        return reply.code(202).send({data:{id}});
      }catch(error){return failure(error,request,reply);}
    }
    const parsed = taskSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: { code: 'AI_INPUT_INVALID', message: '任务内容无效或过长' }, requestId: request.id });
    const admin = actor(request);
    if (isCharacterTextTask(parsed.data.kind) && !admin.superAdmin && !admin.permissions.includes('character.write')) return reply.code(403).send({ error: { message: '没有角色编辑权限' } });
    const settings=await readModelSettings(pool);try{selectTextModels(settings,parsed.data.modelId,parsed.data.expectedModel);if(parsed.data.modelId)parsed.data.expectedModel??=settings.models.find(m=>(m.id??m.model)===parsed.data.modelId)!.model;}catch(error){return failure(error,request,reply);}
    try { const id = await submitAITask(pool, taskQueue(), admin.id, parsed.data); return reply.code(202).send({ data: { id } }); } catch (error) { return failure(error, request, reply); }
  });
  app.get('/ai/tasks/:id', { config: { permission: 'ai.manage' } }, async (request, reply) => {
    const params = z.object({ id: z.uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: { message: '任务标识无效' } });
    reply.header('Cache-Control', 'private, no-store');
    const admin = actor(request);
    const projection = admin.superAdmin
      ? `case when kind='client-chat' then coalesce(result,'{}'::jsonb) || jsonb_build_object('text',
          (select string_agg(text, E'\\n\\n' order by part) from chat_messages where task_id=ai_tasks.id and role='assistant'))
          else result end as result`
      : `${taskMetrics} || jsonb_build_object('timing',result->'timing') as result`;
    const diagnosticPrompt = admin.superAdmin ? `case when kind in ('chat-opening','chat-summary') then
      concat_ws(E'\\n\\n',input->>'instructions',input->>'input') end` : 'null::text';
    try {
      const { rows } = await pool.query(`select id,kind,status,${projection},error_code,error_message,created_at,started_at,finished_at,
        coalesce(input->>'retryOf',input->>'recoveryOf') as parent_task_id,${aiTaskPrioritySql},
        ${diagnosticPrompt} as prompt, null::text as input from ai_tasks where id=$1 and ${clientTaskScope}`, [params.data.id]);
      if (rows.length === 1) {
        if (admin.superAdmin) {
          await pool.query('insert into admin_audit_logs (admin_user_id,action,target_id) values ($1,$2,$3)',
            [admin.id, `ai.${rows[0].kind}.diagnostics.read`, params.data.id]);
        }
        return { data: { ...rows[0], payloadVisible: Boolean(admin.superAdmin), canManage:false } };
      }
      const mediaKinds = Object.keys(mediaTaskTimeoutMinutes);
      const {rows:[task]}=await pool.query(`select t.id,t.kind,t.status,
          case when t.kind='client-photo' then t.result
            when t.kind='client-voice' or t.kind=any($3::text[]) then ${taskMetrics} || jsonb_build_object(
              'upstreamRequests',t.result->'upstreamRequests','upstreamResponses',t.result->'upstreamResponses')
            else ${taskMetrics} end as result,t.error_code,t.error_message,t.created_at,t.started_at,t.finished_at,
          ${aiTaskPrioritySql},case when t.kind='client-photo' or t.kind=any($3::text[]) then t.input->>'prompt' end as prompt,p.id is not null as "hasPhoto"
          from ai_tasks t ${taskPhotoJoin} where t.id=$1 and t.admin_user_id is distinct from $2`,[params.data.id,admin.id,mediaKinds]);
      if(task){
        if(task.kind==='client-photo'){
          await pool.query('insert into admin_audit_logs (admin_user_id,action,target_id) values ($1,$2,$3)',
            [admin.id,'ai.client-photo.diagnostics.read',params.data.id]);
        }
        return {data:{...task,canManage:false,payloadVisible:task.kind==='client-photo'||task.kind==='client-voice'||mediaKinds.includes(task.kind)}};
      }
      const ownedTask = await readAITask(pool, params.data.id, admin.id);
      const prompt = mediaKinds.includes(ownedTask.kind) ? ownedTask.input?.prompt : undefined;
      return { data: { ...ownedTask, prompt, canManage:true } };
    } catch (error) { return failure(error, request, reply); }
  });
  app.get('/ai/tasks/:id/photo', {config:{permission:'ai.manage'}}, async(request,reply)=>{
    const params=z.object({id:z.uuid()}).safeParse(request.params);
    if(!params.success)return reply.code(400).send({error:{message:'任务标识无效'}});
    const {rows:[photo]}=await pool.query(`select p.id,p.provider,p.location,p.object_key,p.mime_type
      from ai_tasks t ${taskPhotoJoin} where t.id=$1 and p.id is not null`,[params.data.id]);
    if(!photo)return reply.code(404).send({error:{message:'任务照片不存在'}});
    try{
      const image=await readStoredChatPhoto(storage??createStorageRegistry(),photo);
      return reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff').type(image.mime).send(image.body);
    }catch{return reply.code(503).send({error:{message:'照片暂时无法读取'}});}
  });
  app.post('/ai/tasks/:id/requeue',{config:{permission:'ai.manage'}},async(request,reply)=>{
    const params=z.object({id:z.uuid()}).safeParse(request.params);if(!params.success||!z.object({}).strict().safeParse(request.body).success)return reply.code(400).send({error:{message:'参数无效'}});
    const admin=actor(request);const parent=(await pool.query("select input from ai_tasks where id=$1 and admin_user_id=$2 and status='failed'",[params.data.id,admin.id])).rows[0];
    if(!parent)return reply.code(404).send({error:{message:'可重新入队的任务不存在'}});
    if(isRetiredChatTask(parent.input?.kind))return failure(new OpenAIError('AI_TEST_KIND_RETIRED',409,'旧版对话测试已下线，请新建测试'),request,reply);
    if(['image','image-edit','video','speech'].includes(parent.input?.kind))return reply.code(409).send({error:{code:'AI_IMAGE_REQUEUE_UNSAFE',message:'媒体生成可能已在供应商执行，请先核对任务状态；如需再次生成，请创建新任务'}});
    const task=taskSchema.safeParse({...parent.input,id:randomUUID()});if(!task.success)return reply.code(400).send({error:{message:'原任务内容无效'}});
    if(isCharacterTextTask(task.data.kind)&&!admin.superAdmin&&!admin.permissions.includes('character.write'))return reply.code(403).send({error:{message:'没有角色编辑权限'}});
    try{return reply.code(202).send({data:{id:await submitAITask(pool,taskQueue(),admin.id,task.data,params.data.id)}});}catch(error){return failure(error,request,reply);}
  });
  app.post('/ai/tasks/:id/cancel',{config:{permission:'ai.manage'}},async(request,reply)=>{
    const params=z.object({id:z.uuid()}).safeParse(request.params);if(!params.success||!z.object({}).strict().safeParse(request.body).success)return reply.code(400).send({error:{message:'参数无效'}});
    const changed=await pool.query("update ai_tasks set status='cancelled',finished_at=now(),error_code='AI_CANCELLED',error_message='任务已取消' where id=$1 and admin_user_id=$2 and status in ('queued','running') returning id",[params.data.id,actor(request).id]);
    if(changed.rowCount!==1)return reply.code(409).send({error:{message:'任务已结束或不存在'}});
    const queue=taskQueue();await queue.client;await connection!.publish('aip:ai:cancel',params.data.id);await connection!.publish(AI_CHANNEL,params.data.id);return {data:{id:params.data.id}};
  });
  app.get('/ai/tasks', { config: { permission: 'ai.manage' } }, async (request,reply) => {
    const parsed=z.object({page:z.coerce.number().int().min(1).max(100000).default(1),pageSize:z.coerce.number().int().min(1).max(100).default(20),kind:z.enum(['chat','image','image-edit','video','speech']).default('chat'),status:z.enum(['','queued','running','completed','failed','cancelled']).default(''),keyword:z.string().trim().max(100).default('')}).strict().safeParse(request.query);
    if(!parsed.success)return reply.code(400).send({error:{code:'AI_INPUT_INVALID',message:'分页或筛选参数无效'}});
    const {page,pageSize,kind,status,keyword}=parsed.data;
    const admin=actor(request);
    const values=[status,keyword,kind];
    const where=`queue_scope=$3 and ($1::text='' or status=$1) and ($2::text='' or position(lower($2) in lower(id::text||' '||kind||' '||coalesce(result->>'model',input->>'expectedModel','')||' '||case kind when 'image' then '文生图测试' when 'image-edit' then '图生图测试' when 'video' then '图生视频测试' when 'speech' then '语音合成测试' when 'persona' then '角色设定' when 'character-signature' then '角色签名' when 'translation' then '译文生成' when 'character-translation' then '角色译文' when 'test' then '后台测试' when 'client-chat' then '客户端对话' when 'client-photo' then '聊天生图' when 'client-voice' then '聊天语音' when 'chat-opening' then '开场白 主动消息' when 'chat-summary' then '聊天摘要' else '对话测试' end))>0)`;
    const [rows,total,counts]=await Promise.all([
      pool.query(`select id,kind,status,${taskMetrics} as result,error_code,error_message,created_at,started_at,finished_at,${aiTaskPrioritySql},
        coalesce(admin_user_id=$6,false) as "canManage" from ai_tasks where ${where} order by created_at desc,id desc limit $4 offset $5`,[...values,pageSize,(page-1)*pageSize,admin.id]),
      pool.query(`select count(*)::int as total from ai_tasks where ${where}`,values),
      pool.query('select status,count(*)::int as count from ai_tasks where queue_scope=$1 group by status',[kind]),
    ]);
    reply.header('Cache-Control','private, no-store');
    return {data:rows.rows,pagination:{page,pageSize,total:total.rows[0].total},summary:Object.fromEntries(counts.rows.map(row=>[row.status,row.count]))};
  });
  app.get('/ai/tasks/:id/events', { config: { permission: 'ai.manage' } }, async (request, reply) => {
    const params = z.object({ id: z.uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: { message: '任务标识无效' } });
    const id = params.data.id; const owner = actor(request).id;
    let eventDeadline=121000;
    try {
      const task=await readAITask(pool,id,owner);
      if(Object.hasOwn(mediaTaskTimeoutMinutes,task.kind))eventDeadline=Math.max(1000,new Date(task.deadline_at).getTime()-Date.now()+1000);
    } catch (error) { return failure(error, request, reply); }
    taskQueue(); const sub = connection!.duplicate({ lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 1 }); subscriptions.add(sub);
    sub.on('error', () => request.log.warn({ event:'ai_task_subscription_error',requestId:request.id }));
    try { await sub.connect(); await sub.subscribe(AI_CHANNEL); } catch { subscriptions.delete(sub); sub.disconnect(); return reply.code(503).send({ error: { message: '任务通知暂不可用，请稍后查看任务' } }); }
    reply.hijack(); reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-store', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
    let ended = false;
    // 释放单个任务的订阅和心跳，不取消后台任务。
    const close = () => { if (ended) return; ended = true; clearInterval(heartbeat); clearTimeout(deadline); subscriptions.delete(sub); sub.disconnect(); reply.raw.end(); };
    // 从权威数据库读取本人结果并推送，Redis 通知不携带私密内容。
    const deliver = async () => {
      if (ended) return;
      try { const task = await readAITask(pool, id, owner); if (!ended) reply.raw.write(`event: task\ndata: ${JSON.stringify(task)}\n\n`); if (['completed', 'failed','cancelled'].includes(task.status)) close(); }
      catch { close(); }
    };
    const heartbeat = setInterval(() => { if (!ended) reply.raw.write(': heartbeat\n\n'); }, 15000);
    const deadline = setTimeout(() => { void deliver().finally(close); }, eventDeadline);
    sub.on('message', (_channel, taskId) => { if (taskId === id) void deliver(); });
    sub.on('error', close); reply.raw.on('close', close);
    await deliver(); return reply;
  });
}
