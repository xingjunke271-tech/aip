import { chatTaskMetrics } from '../modules/chat/reply/chat-task-metrics.js';
import { readModelSettings, selectTextModels, type Attempt } from '../modules/ai/text/ai-service.js';
import { randomUUID } from 'node:crypto';
import { processClientChat } from '../modules/chat/reply/chat-worker.js';
import { refreshChatSummary } from '../modules/chat/memory/chat-summary.js';
import { CHAT_PENDING_CHANNEL,chatPresenceIntervalMs,publishChatWorkerPresence,readChatOnline } from '../modules/chat/realtime/chat-presence.js';
import { CHAT_OPENING_CHANNEL,claimChatOpening,deliverChatOpening } from '../modules/chat/outreach/chat-opening.js';
import { OpenAIError } from '../modules/ai/providers/openai.js';
import { startBalanceScheduler } from '../modules/ai/channels/balance-scheduler.js';
import { claimAITask, failOwnedAITask, releaseAITask, renewAITaskLease, nextTaskDeadline, type TaskScope, type ClaimedTask } from '../modules/ai/tasks/task-concurrency.js';
import { CHAT_PHOTO_CHANNEL, refundFailedChatPhotos } from '../modules/chat/photos/chat-photos.js';
import { CHAT_VOICE_CHANNEL,refundFailedChatVoices } from '../modules/chat/voice/chat-voices.js';
import { enqueueClientChats } from '../modules/chat/reply/chat-pending.js';
import { CHAT_READ_CHANNEL } from '../modules/chat/realtime/chat-unread.js';
import { CLIENT_ACCOUNT_CHANNEL } from '../modules/commerce/account-overview.js';
import { AI_WAKE_CHANNEL, notifyAITasks, notifySubmittedTask } from '../modules/ai/tasks/task-notifications.js';
import { FRWI_WAKE_CHANNEL, MEDIA_WORKER_INTERRUPTED, createImageQueue, processImageTask, wakeImageTask } from '../modules/ai/media/image-tasks.js';
import Fastify from 'fastify';
import { Worker } from 'bullmq';
import { readConfig } from '../infrastructure/config.js';
import { createInfrastructure } from '../infrastructure/connections.js';
import { createQueueConnection } from '../infrastructure/queue.js';
import { registerShutdown } from '../infrastructure/shutdown.js';
import { AI_PREFIX, AI_CHANNEL, createAIQueue, processAITask } from '../modules/ai/text/ai-tasks.js';

const config=readConfig();const infrastructure=createInfrastructure(config);const pool=infrastructure.pool;
const connection=createQueueConnection(config.QUEUE_REDIS_URL,'worker');
const notifier=createQueueConnection(config.QUEUE_REDIS_URL,'producer');
const subscriber=createQueueConnection(config.QUEUE_REDIS_URL,'worker');
const queues={chat:createAIQueue(notifier),image:createImageQueue(notifier),'image-edit':createImageQueue(notifier,'image-edit'),video:createImageQueue(notifier,'video'),speech:createImageQueue(notifier,'speech')};
const scopes:TaskScope[]=['chat','image','image-edit','video','speech'];
const states={ speech:{active:0,draining:false,dirty:false,timer:undefined as NodeJS.Timeout|undefined},video:{active:0,draining:false,dirty:false,timer:undefined as NodeJS.Timeout|undefined},'image-edit':{active:0,draining:false,dirty:false,timer:undefined as NodeJS.Timeout|undefined},chat:{active:0,draining:false,dirty:false,timer:undefined as NodeJS.Timeout|undefined},image:{active:0,draining:false,dirty:false,timer:undefined as NodeJS.Timeout|undefined}};
const controllers=new Map<string,AbortController>();const executions=new Set<Promise<void>>();const drains=new Set<Promise<void>>();
let closing=false;let repairing=false;
let retryChatScan = false;
let clientChatReady = false;
let chatPresenceCheck: Promise<void> | undefined;
let summaryRun: Promise<void> | undefined;
const summaryStop = new AbortController();
const openingStop = new AbortController();
let openingRun: Promise<void> | undefined;
let openingTimer: NodeJS.Timeout | undefined;
let openingDirty = false;
const chatWorkerId = randomUUID();
const chatTaskTimeout = Symbol('chat-task-timeout');
const chatLeaseLost = Symbol('chat-lease-lost');

// 按已配置和真实调用形成的通道状态更新本实例的在线资格。
function refreshChatPresence() {
  if (closing) return Promise.resolve();
  return chatPresenceCheck ??= (async () => {
    let ready = false;
    if (subscriber.status === 'ready' && notifier.status === 'ready') {
      try { ready = selectTextModels(await readModelSettings(pool)).length > 0; }
      catch { ready = false; }
    }
    if (closing) return;
    try { await publishChatWorkerPresence(notifier,chatWorkerId,ready); }
    catch { ready = false; }
    const resumed = ready && !clientChatReady;
    clientChatReady = ready;
    if (resumed) {
      retryChatScan = true;
      wake('chat');
    }
  })().finally(() => { chatPresenceCheck = undefined; });
}

// 释放本实例名额，迟到回调不会再次扣减计数。
function releaseLocalExecution(scope:TaskScope,id:string,controller:AbortController){
  if(controllers.get(id)!==controller)return false;
  controllers.delete(id);
  states[scope].active--;
  return true;
}

// 结束超时或失去租约的本地执行，迟到结果仍受数据库凭证约束。
function abortExpiredExecution(scope:TaskScope,id:string,reason: symbol){
  const controller=controllers.get(id);
  if(!controller)return;
  controller.abort(reason);
  if(releaseLocalExecution(scope,id,controller))wake(scope);
}

// 在处理器退出后释放数据库租约，再通知其他副本领取下一条任务。
async function execute(task:ClaimedTask,scope:TaskScope){
  const controller=new AbortController();controllers.set(task.id,controller);
  if(closing)controller.abort(MEDIA_WORKER_INTERRUPTED);
  const isClientChat = task.kind==='client-chat';
  const deadline = new Date(task.deadline_at).getTime();
  const timer = isClientChat
    ? setTimeout(()=>abortExpiredExecution(scope,task.id,chatTaskTimeout),Math.max(1,deadline-Date.now()))
    : undefined;
  let interrupted = false;
  let failed = false;
  let renewal:NodeJS.Timeout|undefined;
  const renewalInterval = isClientChat ? 5000 : 30000;
  // 执行期间定期续租，失去凭证时退出当前处理器。
  async function renewLease(){
    if(controller.signal.aborted)return;
    if(!await renewAITaskLease(pool,task).catch(()=>false)){
      controller.abort(isClientChat ? (Date.now()>=deadline ? chatTaskTimeout : chatLeaseLost) : MEDIA_WORKER_INTERRUPTED);
      return;
    }
    if(!controller.signal.aborted)renewal=setTimeout(renewLease,renewalInterval);
  }
  if(isClientChat || scope!=='chat')renewal=setTimeout(renewLease,renewalInterval);
  try{
    if(isClientChat) {
      const result = await processClientChat(task,pool,controller.signal,undefined,()=>{
        void notifier.publish(AI_CHANNEL,task.id).catch(()=>undefined);
      });
      if (result) {
        clearTimeout(renewal);
        await notifier.publish(AI_CHANNEL,task.id).catch(()=>undefined);
        wake('chat');
        if (result.saveMemories) {
          await result.saveMemories().catch(()=>console.error(JSON.stringify({event:'chat_memory_save_failed',taskId:task.id})));
          wakeChatOpenings();
        }
        void notifier.publish(CLIENT_ACCOUNT_CHANNEL,result.userId).catch(()=>undefined);
        for(const media of result.mediaTasks){
          wake(media.scope);
          void notifySubmittedTask(pool,queues[media.scope],media.scope,media.id);
        }
      }
    } else {
      await notifier.publish(AI_CHANNEL,task.id).catch(()=>undefined);
      if(scope!=='chat')await processImageTask(task,pool,notifier,controller.signal);
      else await processAITask(task,pool,notifier,undefined,controller.signal);
    }
  }catch(error){
    const known=isClientChat && error instanceof OpenAIError ? error : undefined;
    const reason = controller.signal.reason;
    interrupted = isClientChat && closing && reason===MEDIA_WORKER_INTERRUPTED;
    const failure = interrupted ? {code:'AI_WORKER_RESTART',message:'Worker 中断'}
      : reason===chatTaskTimeout ? {code:'AI_TASK_TIMEOUT',message:'AI 任务超时'}
      : reason===chatLeaseLost ? {code:'AI_WORKER_INTERRUPTED',message:'Worker 中断，聊天执行租约失效'}
      : {code:known?.code ?? 'AI_TASK_INTERRUPTED',message:known?.message ?? '任务执行中断'};
    console.error(JSON.stringify({event:'ai_task_processor_error',id:task.id,scope,code:failure.code}));
    failed = await failOwnedAITask(pool,task,{
      ...failure,
      result:known ? chatTaskMetrics((known as OpenAIError & { attempts?: Attempt[] }).attempts ?? []) : undefined,
    }).catch(()=>false);
    if (scope === 'chat' && !closing) await refreshChatPresence();
  }finally{
    clearTimeout(timer);
    clearTimeout(renewal);
    controller.abort();
    await releaseAITask(pool,task).catch(()=>console.error(JSON.stringify({event:'ai_lease_release_failed',id:task.id})));
    releaseLocalExecution(scope,task.id,controller);
    if (failed) await notifier.publish(AI_CHANNEL,task.id).catch(()=>undefined);
    wake(scope);
    if(!closing || interrupted || scope!=='chat')await notifyAITasks(queues[scope],scope).catch(()=>undefined);
  }
}

// 模型终态和好感度更新分别发送通知，状态通知不阻塞后续领取。
function publishDispatchChanges(scope:TaskScope,changes:Awaited<ReturnType<typeof nextTaskDeadline>>){
  for(const task of changes.expired){
    if(task.kind==='client-chat')abortExpiredExecution(scope,task.id,task.error_code==='AI_WORKER_INTERRUPTED'?chatLeaseLost:chatTaskTimeout);
    else controllers.get(task.id)?.abort();
  }
  void Promise.allSettled([
    ...[...changes.expired,...changes.unavailable].map(task=>notifier.publish(AI_CHANNEL,task.id)),
    ...changes.scored.map(score=>notifier.publish(CHAT_READ_CHANNEL,score.userId+':'+score.characterId)),
  ]);
}

// 合并同类型的重复通知，空闲执行槽只通过数据库事务领取任务。
function wake(scope:TaskScope){
  if(closing)return;
  const state=states[scope];state.dirty=true;if(state.draining)return;state.draining=true;
  const draining=drain(scope).finally(()=>{
    state.draining=false;drains.delete(draining);
    if(state.dirty)wake(scope);
    else if(scope==='chat')wakeChatOpenings();
  });
  drains.add(draining);
}

// 按数据库优先级填充本实例并发，截止时间使用单次定时器而非频繁轮询。
async function drain(scope:TaskScope){
  const state=states[scope];
  try{
    do{
      state.dirty=false;
      const checkStarted = new Date();
      const deadlines=await nextTaskDeadline(pool,scope,checkStarted);
      publishDispatchChanges(scope,deadlines);
      if(scope==='image-edit'){
        const refunds=await refundFailedChatPhotos(pool);
        for(const user of refunds.users)void notifier.publish(CLIENT_ACCOUNT_CHANNEL,user).catch(()=>undefined);
        for(const change of refunds.changes)void notifier.publish(CHAT_PHOTO_CHANNEL,change).catch(()=>undefined);
        if(refunds.more)state.dirty=true;
      }
      if(scope==='speech'){
        const refunds=await refundFailedChatVoices(pool);
        for(const change of refunds.changes){
          void notifier.publish(CLIENT_ACCOUNT_CHANNEL,change.user).catch(()=>undefined);
          void notifier.publish(CHAT_VOICE_CHANNEL,change.key).catch(()=>undefined);
        }
        if(refunds.more)state.dirty=true;
      }
      if (scope === 'chat' && clientChatReady) {
        const retryFailed = retryChatScan;
        retryChatScan = false;
        const admitted = await enqueueClientChats(pool,{retryFailed});
        void Promise.allSettled(admitted.map(task=>notifier.publish(AI_CHANNEL,task.id)));
      }
      while(!closing&&state.active<config.WORKER_CONCURRENCY){
        const task=await claimAITask(pool,scope,clientChatReady);if(!task)break;
        state.active++;const execution=execute(task,scope).finally(()=>executions.delete(execution));executions.add(execution);
      }
      // 领取后重新读取，覆盖新任务和崩溃实例遗留的租约。
      const next=await nextTaskDeadline(pool,scope,checkStarted);
      publishDispatchChanges(scope,next);
      clearTimeout(state.timer);
      if(!closing&&next.next!==undefined)state.timer=setTimeout(()=>{
        if(next.recoveryAt!==undefined && next.recoveryAt<=Date.now())retryChatScan=true;
        wake(scope);
      },Math.max(10,next.next-Date.now()+10));
    }while(state.dirty&&!closing);
  }catch{
    console.error(JSON.stringify({event:'ai_database_dispatch_failed',scope}));
    clearTimeout(state.timer);if(!closing)state.timer=setTimeout(()=>wake(scope),5000);
  }
}

// 启动和每 30 秒补扫未回复聊天，并补发未成功写出的唤醒通知。
async function repairNotifications(){
  if(closing||repairing)return;repairing=true;
  retryChatScan = true;
  wake('chat');
  wake('image-edit');
  wake('speech');
  try{
    const rows=(await pool.query("select id,queue_scope from ai_tasks where wake_pending=true and status='queued' order by created_at limit 200")).rows as {id:string;queue_scope:TaskScope}[];
    for(const scope of scopes){const ids=rows.filter(row=>row.queue_scope===scope).map(row=>row.id);if(!ids.length)continue;await notifyAITasks(queues[scope],scope);await pool.query("update ai_tasks set wake_pending=false where id=any($1::uuid[]) and status='queued'",[ids]);}
  }catch{console.error(JSON.stringify({event:'ai_wake_repair_failed'}));}finally{repairing=false;}
}

// 到期定时器和通知只唤醒领取，开场放在普通聊天调度之后。
function wakeChatOpenings() {
  if (closing) return;
  openingDirty = true;
  if (openingRun) return;
  clearTimeout(openingTimer);
  openingRun = (async () => {
    do {
      openingDirty = false;
      clearTimeout(openingTimer);
      const {job,next} = await claimChatOpening(pool,clientChatReady);
      if (job) {
        try {
          const delivered=await deliverChatOpening(pool,job,openingStop.signal,()=>readChatOnline(notifier));
          if (delivered) {
            for(const media of delivered.mediaTasks){
              wake(media.scope);
              void notifySubmittedTask(pool,queues[media.scope],media.scope,media.id);
            }
            if(delivered.mediaTasks.length)void notifier.publish(CLIENT_ACCOUNT_CHANNEL,job.user_id).catch(()=>undefined);
            await notifier.publish(CHAT_OPENING_CHANNEL,job.id).catch(()=>{
              console.error(JSON.stringify({event:'chat_opening_notification_failed',id:job.id}));
            });
          }
        } finally {
          wake('chat');
          void notifier.publish(AI_WAKE_CHANNEL,'chat').catch(()=>undefined);
        }
      } else if (next && !closing) {
        openingTimer = setTimeout(wakeChatOpenings,Math.max(10,next.getTime()-Date.now()+10));
      }
    } while (openingDirty && !closing);
  })().catch(()=>{
    if (!closing) console.error(JSON.stringify({event:'chat_opening_dispatch_failed'}));
  }).finally(()=>{
    openingRun=undefined;
    if (openingDirty) wakeChatOpenings();
  });
}

// 本实例聊天执行和领取空闲时，每次最多压缩一个会话。
function runChatSummary() {
  if (closing || !clientChatReady || summaryRun || states.chat.active || states.chat.draining) return;
  summaryRun = refreshChatSummary(pool, summaryStop.signal)
    .catch(()=>{ if (!closing) console.error(JSON.stringify({event:'chat_summary_failed'})); })
    .finally(()=>{ summaryRun=undefined; });
}

subscriber.on('message',(channel,value)=>{
  if(channel===CHAT_PENDING_CHANNEL)wake('chat');
  else if(channel===FRWI_WAKE_CHANNEL)wakeImageTask(value);
  else if(channel==='aip:ai:cancel')controllers.get(value)?.abort();
  else if(value==='chat'||value==='image'||value==='image-edit'||value==='video'||value==='speech')wake(value);
});
subscriber.on('ready',()=>{void refreshChatPresence();for(const scope of scopes)wake(scope);});
subscriber.on('close',()=>{clientChatReady=false;void refreshChatPresence();});
await subscriber.subscribe('aip:ai:cancel',FRWI_WAKE_CHANNEL,AI_WAKE_CHANNEL,CHAT_PENDING_CHANNEL);
// 通知消费者仅广播唤醒，完成通知不表示任何业务任务已完成。
const workers=scopes.map(scope=>new Worker(queues[scope].name,async job=>{
  // 兼容升级前遗留通知：只唤醒类型队列，不按旧 job.data.id 执行。
  if(job.name!=='wake'&&job.name!==(scope!=='chat'?'image':'generate'))throw new Error('AI_WAKE_INVALID');
  if(job.name==='wake'&&job.data?.scope!==scope)throw new Error('AI_WAKE_INVALID');
  wake(scope);await notifier.publish(AI_WAKE_CHANNEL,scope);
},{connection,prefix:AI_PREFIX,concurrency:8}));
for(const worker of workers)worker.on('error',()=>console.error(JSON.stringify({event:'ai_notification_worker_error'})));
notifier.on('ready',()=>{void refreshChatPresence();for(const scope of scopes)wake(scope);});
notifier.on('close',()=>{clientChatReady=false;});
// 清除旧版 BullMQ 执行并发限额，实际限额仅由数据库领取事务控制。
await Promise.all(scopes.map(scope=>queues[scope].removeGlobalConcurrency()));
for(const scope of scopes)wake(scope);
const balances=startBalanceScheduler(pool);
const repairTimer=setInterval(()=>void repairNotifications(),30000);
const summaryTimer=setInterval(runChatSummary,20000);
const chatPresenceTimer=setInterval(()=>void refreshChatPresence(),chatPresenceIntervalMs);
void refreshChatPresence();
void repairNotifications();
const health=Fastify();
health.get('/health',async(_request,reply)=>{
  const postgres=await pool.query('select 1').then(()=>true,()=>false);
  const redis=await notifier.ping().then(()=>true,()=>false);const consuming=!closing&&subscriber.status==='ready'&&workers.every(worker=>worker.isRunning());
  return reply.code(postgres&&redis&&consuming?200:503).send({status:postgres&&redis&&consuming?'ok':'degraded',postgres,queue:redis,consuming});
});
// 停止领取，等待在途处理器退出，再释放通知连接与数据库。
async function close(){
  closing=true;clientChatReady=false;clearInterval(chatPresenceTimer);
  clearInterval(summaryTimer);summaryStop.abort();
  clearTimeout(openingTimer);openingStop.abort();
  await chatPresenceCheck;
  await publishChatWorkerPresence(notifier,chatWorkerId,false).catch(()=>undefined);
  await balances.close();clearInterval(repairTimer);for(const scope of scopes)clearTimeout(states[scope].timer);
  for(const controller of controllers.values())controller.abort(MEDIA_WORKER_INTERRUPTED);
  await Promise.all(workers.map(worker=>worker.close()));await Promise.allSettled([...drains]);
  // 关闭期间刚完成领取的任务也必须退出。
  for(const controller of controllers.values())controller.abort(MEDIA_WORKER_INTERRUPTED);await Promise.allSettled([...executions]);
  await Promise.allSettled([summaryRun,openingRun]);
  await health.close();await Promise.all(scopes.map(scope=>queues[scope].close()));connection.disconnect();notifier.disconnect();subscriber.disconnect();await infrastructure.close();
}
registerShutdown(close,120000);
try{await health.listen({host:config.HOST,port:Number(process.env.AI_WORKER_HEALTH_PORT??3011)});}catch{await close();process.exitCode=1;}
