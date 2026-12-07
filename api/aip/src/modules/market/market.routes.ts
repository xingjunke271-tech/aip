import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { clientError } from '../../locales/client-errors.js';
import { createQueueConnection } from '../../infrastructure/queue.js';
import { CHAT_CHARACTER_CHANNEL } from '../chat/relationship/chat-affinity.js';
import type { NotifyClientAccount } from '../commerce/account-overview.js';
import type { createStorageRegistry } from '../file/storage.js';
import { isClientWriteOriginAllowed,readClientAccount } from '../user-management/client-auth.routes.js';
import { CLIENT_MARKET_CHANNEL } from './market-access.js';
import { applyMarketAction,MarketError,readMarket } from './market.service.js';

const price=z.number().int().min(1).max(100000000);
const actionSchema=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('list'),characterId:z.uuid(),price}).strict(),
  z.object({kind:z.literal('share'),characterId:z.uuid()}).strict(),
  z.object({kind:z.literal('request'),characterId:z.uuid(),price,note:z.string().trim().max(300)}).strict(),
  z.object({kind:z.enum(['withdraw','join','accept','reject','cancel','buy']),offerId:z.uuid()}).strict(),
]);
const operation=z.object({requestId:z.uuid(),action:actionSchema}).strict();
const listingQuery=z.object({page:z.coerce.number().int().min(1).max(10000).default(1),
  view:z.enum(['market','mine']).default('market'),
  kind:z.enum(['all','sale','share']).default('all'),
  language:z.enum(['zh-CN','zh-TW','en','ja','ko']).default('zh-CN')}).strict();

/** 注册正式角色市场的浏览、挂牌、申请、共享与成交接口。 */
export function registerClientMarket(app:FastifyInstance,pool:pg.Pool, storage:ReturnType<typeof createStorageRegistry>,
  resourceDomain:string,rateLimit:(key:string,limit:number,seconds:number)=>Promise<boolean>,
  queueUrl?:string,notifyAccount?:NotifyClientAccount) {
  let broker:ReturnType<typeof createQueueConnection>|undefined;
  app.addHook('onClose',async()=>{broker?.disconnect();});
  app.addHook('onRequest',async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    if(request.method!=='GET'&&!isClientWriteOriginAllowed(request))return reply.code(403).send(clientError(request,'invalidOrigin'));
    const account=await readClientAccount(pool,request);
    if(!account)return reply.code(401).send(clientError(request,'signInRequired'));
    request.chatUserId=account.id;
  });
  app.get('/',async(request,reply)=>{
    const query=listingQuery.safeParse(request.query);
    if(!query.success)return reply.code(400).send(clientError(request,'invalidRequest'));
    return readMarket(pool,request.chatUserId,query.data,storage,resourceDomain);
  });
  app.post('/operations',{bodyLimit:4096},async(request,reply)=>{
    const input=operation.safeParse(request.body);
    if(!input.success)return reply.code(400).send(clientError(request,'invalidRequest'));
    if(!await rateLimit('market:'+request.chatUserId,30,60))return reply.code(429).send(clientError(request,'chatBusy'));
    try{
      const result=await applyMarketAction(pool,request.chatUserId,input.data.requestId,input.data.action);
      for(const user of result.notifyUsers)notifyAccount?.(user);
      if(queueUrl){
        broker??=createQueueConnection(queueUrl,'producer');
        for(const user of result.notifyUsers)void broker.publish(CLIENT_MARKET_CHANNEL,user).catch(()=>undefined);
        if(result.changedAccess)void broker.publish(CHAT_CHARACTER_CHANNEL,result.characterId).catch(()=>undefined);
      }
      return {data:{offerId:result.offerId,characterId:result.characterId}};
    }catch(error){
      if(!(error instanceof MarketError))throw error;
      return reply.code(error.code==='marketMemberRequired'||error.code==='marketSellerRequired'?403:409)
        .send({...clientError(request,error.code),requestId:request.id});
    }
  });
}
