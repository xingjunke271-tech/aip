import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { createQueueConnection } from '../../../infrastructure/queue.js';
import { clientError } from '../../../locales/client-errors.js';
import { createImageQueue } from '../../ai/media/image-tasks.js';
import { OpenAIError } from '../../ai/providers/openai.js';
import { notifySubmittedTask } from '../../ai/tasks/task-notifications.js';
import { CLIENT_ACCOUNT_CHANNEL } from '../../commerce/account-overview.js';
import type { createStorageRegistry } from '../../file/storage.js';
import { CHAT_VOICE_CHANNEL,queueChatVoice,readChatVoiceContent } from './chat-voices.js';
import { readClientChatSettings,saveClientChatSettings } from '../conversation/chat-settings.js';
import { chatLanguage } from '../reply/chat-worker.js';

const params=z.object({id:z.uuid()});
const settings=z.object({receiveVoice:z.boolean(),autoUnlockVoice:z.boolean(),autoUnlockImage:z.boolean()})
  .partial().strict().refine(value=>Object.keys(value).length>0);

/** 注册继承聊天会话鉴权的录音回听、语音解锁和偏好接口。 */
export function registerChatVoiceRoutes(app:FastifyInstance,pool:pg.Pool,storage:ReturnType<typeof createStorageRegistry>,queueUrl:string,
  rateLimit:(key:string,limit:number,seconds:number)=>Promise<boolean>){
  let producer:ReturnType<typeof createQueueConnection>|undefined;
  let speech:ReturnType<typeof createImageQueue>|undefined;
  app.addHook('onClose',async()=>{try{await speech?.close();}finally{producer?.disconnect();}});

  app.get('/settings',async request=>({data:await readClientChatSettings(pool,request.chatUserId)}));
  app.put('/settings',async(request,reply)=>{
    const value=settings.safeParse(request.body);
    if(!value.success)return reply.code(400).send(clientError(request,'invalidRequest'));
    return {data:await saveClientChatSettings(pool,request.chatUserId,value.data)};
  });

  app.get('/voice/:id/content',async(request,reply)=>{
    const id=params.safeParse(request.params);
    if(!id.success)return reply.code(400).send(clientError(request,'invalidRequest'));
    const recording=await readChatVoiceContent(pool,storage,request.chatUserId,id.data.id);
    if(!recording)return reply.code(404).send(clientError(request,'voiceUnavailable'));
    reply.type(recording.mime).header('X-Content-Type-Options','nosniff').header('Accept-Ranges','bytes');
    const length=recording.body.length;
    if(request.headers.range){
      const range=/^bytes=(\d*)-(\d*)$/.exec(request.headers.range);
      const start=range?.[1]?Number(range[1]):Math.max(0,length-Number(range?.[2]));
      const end=range?.[1]&&range[2]?Math.min(Number(range[2]),length-1):length-1;
      if(!range||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=length)return reply.code(416).header('Content-Range',`bytes */${length}`).send();
      return reply.code(206).header('Content-Range',`bytes ${start}-${end}/${length}`).send(recording.body.subarray(start,end+1));
    }
    return reply.send(recording.body);
  });

  app.post('/voice/:id/unlock',async(request,reply)=>{
    const id=params.safeParse(request.params);
    if(!id.success)return reply.code(400).send(clientError(request,'invalidRequest'));
    const user=request.chatUserId;
    if(!await rateLimit('chat-voice:'+user,10,60))return reply.code(429).send(clientError(request,'chatBusy'));
    try{
      const result=await queueChatVoice(pool,user,id.data.id,chatLanguage(request.headers.language));
      if(result.taskId){
        const connection=producer??=createQueueConnection(queueUrl,'producer');
        speech??=createImageQueue(connection,'speech');
        void notifySubmittedTask(pool,speech,'speech',result.taskId);
        void speech.waitUntilReady().then(()=>Promise.allSettled([
          connection.publish(CHAT_VOICE_CHANNEL,[user,result.character,id.data.id].join(':')),
          connection.publish(CLIENT_ACCOUNT_CHANNEL,user),
        ])).catch(()=>undefined);
      }
      return reply.code(202).send({data:result.state});
    }catch(error){
      if(!(error instanceof OpenAIError))throw error;
      const code=error.code==='photoTicketsLow'?'photoTicketsLow':'voiceUnavailable';
      return reply.code(error.statusCode).send(clientError(request,code));
    }
  });
}
