import type { FastifyInstance } from 'fastify';
import type { ClientChatPhotoSubmission } from '@aip/contracts';
import type pg from 'pg';
import { z } from 'zod';
import { clientError } from '../../../locales/client-errors.js';
import { createQueueConnection } from '../../../infrastructure/queue.js';
import { createImageQueue } from '../../ai/media/image-tasks.js';
import { notifySubmittedTask } from '../../ai/tasks/task-notifications.js';
import { OpenAIError } from '../../ai/providers/openai.js';
import type { NotifyClientAccount } from '../../commerce/account-overview.js';
import type { createStorageRegistry } from '../../file/storage.js';
import { isClientWriteOriginAllowed, readClientAccount } from '../../user-management/client-auth.routes.js';
import { CHAT_PENDING_CHANNEL } from '../realtime/chat-presence.js';
import { CHAT_PHOTO_CHANNEL,chatPhotoChangeKey,readChatPhotoContent,readClientAlbum,readPhotoOffer,submitChatPhoto } from './chat-photos.js';

const characterParams=z.object({characterId:z.uuid()});
const selection=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('preset'),presetId:z.uuid()}).strict(),
  z.object({kind:z.literal('custom'),description:z.string().trim().min(1).max(500)}).strict(),
  z.object({kind:z.literal('card'),photoId:z.uuid()}).strict(),
]);
const submit=z.object({requestId:z.uuid(),version:z.number().int().min(0).max(2147483647),selection,privateMode:z.boolean().optional()}).strict();
const albumQuery=z.object({characterId:z.uuid().optional(),before:z.uuid().optional()}).strict();
const imageQuery=z.object({download:z.literal('1').optional()}).strict();
const extensions:Record<string,string>={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
const photoErrors=['requestConflict','priceChanged','photoLocked','photoUnavailable','photoTicketsLow','photoPending','characterPhotoPending'] as const;

// 注册仅对当前账号开放的拍照与相册接口。
export function registerChatPhotoRoutes(app:FastifyInstance,pool:pg.Pool,storage:ReturnType<typeof createStorageRegistry>,
  queueUrl:string,rateLimit:(key:string,limit:number,seconds:number)=>Promise<boolean>,notifyAccount?:NotifyClientAccount){
  let producer:ReturnType<typeof createQueueConnection>|undefined;
  let queue:ReturnType<typeof createImageQueue>|undefined;
  app.addHook('onClose',async()=>{try{await queue?.close();}finally{producer?.disconnect();}});
  app.addHook('onRequest',async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    if(request.method==='POST'&&!isClientWriteOriginAllowed(request))return reply.code(403).send({...clientError(request,'invalidOrigin'),requestId:request.id});
    const account=await readClientAccount(pool,request);
    if(!account)return reply.code(401).send({...clientError(request,'signInRequired'),requestId:request.id});
    request.chatUserId=account.id;
  });
  app.get('/chat/:characterId/photos/offer',async(request,reply)=>{
    const params=characterParams.safeParse(request.params);
    if(!params.success)return reply.code(400).send({...clientError(request,'invalidRequest'),requestId:request.id});
    const data=await readPhotoOffer(pool,request.chatUserId,params.data.characterId);
    if(!data)return reply.code(404).send({...clientError(request,'photoUnavailable'),requestId:request.id});
    return {data};
  });
  app.post('/chat/:characterId/photos',{bodyLimit:4096},async(request,reply)=>{
    const params=characterParams.safeParse(request.params);
    const body=submit.safeParse(request.body);
    if(!params.success||!body.success)return reply.code(400).send({...clientError(request,'invalidRequest'),requestId:request.id});
    const user=request.chatUserId;
    if(!await rateLimit('chat-photo:'+user,10,60))return reply.code(429).send({...clientError(request,'photoPending'),requestId:request.id});
    const {requestId,version,selection,privateMode}=body.data;
    try{
      const result=await submitChatPhoto(pool,user,params.data.characterId,requestId,version,selection,privateMode);
      if(result.queued){
        producer??=createQueueConnection(queueUrl,'producer');
        queue??=createImageQueue(producer,'image-edit');
        void notifySubmittedTask(pool,queue,'image-edit',requestId);
        const connection=producer;
        void queue.waitUntilReady().then(()=>Promise.allSettled([
          connection.publish(CHAT_PENDING_CHANNEL,result.actionMessage?.id??result.message.id),
          connection.publish(CHAT_PHOTO_CHANNEL,chatPhotoChangeKey(user,params.data.characterId,result.message.id)),
        ])).catch(()=>undefined);
        notifyAccount?.(user);
      }
      return reply.code(202).send({data:result.message,actionMessage:result.actionMessage} satisfies ClientChatPhotoSubmission);
    }catch(error){
      if(!(error instanceof OpenAIError))throw error;
      const key=photoErrors.find(code=>code===error.code)??'photoUnavailable';
      return reply.code(error.statusCode).send(clientError(request,key));
    }
  });
  app.get('/album',async(request,reply)=>{
    const query=albumQuery.safeParse(request.query);
    if(!query.success)return reply.code(400).send({...clientError(request,'invalidRequest'),requestId:request.id});
    return readClientAlbum(pool,request.chatUserId,query.data.characterId,query.data.before);
  });
  app.get('/album/:id/content',async(request,reply)=>{
    const params=z.object({id:z.uuid()}).safeParse(request.params);
    const query=imageQuery.safeParse(request.query);
    if(!params.success||!query.success)return reply.code(400).send({...clientError(request,'invalidRequest'),requestId:request.id});
    const image=await readChatPhotoContent(pool,storage,request.chatUserId,params.data.id);
    const ext=image&&extensions[image.mime];
    if(!image||!ext)return reply.code(404).send({...clientError(request,'photoUnavailable'),requestId:request.id});
    if(query.data.download)reply.header('Content-Disposition',`attachment; filename="photo-${params.data.id}.${ext}"`);
    return reply.type(image.mime).header('X-Content-Type-Options','nosniff').send(image.body);
  });
}
