import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { clientError } from '../../../locales/client-errors.js';
import { createQueueConnection } from '../../../infrastructure/queue.js';
import { isClientWriteOriginAllowed, readClientAccount } from '../../user-management/client-auth.routes.js';
import { CHAT_READ_CHANNEL } from '../realtime/chat-unread.js';
import { AssetError, performAssetOperation, readClientAssets } from './chat-assets.js';
import { assetPriceSchema as price, giftIdSchema as giftId } from './asset-catalog-rules.js';
import { CHAT_PENDING_CHANNEL } from '../realtime/chat-presence.js';
import { chatLanguage } from '../reply/chat-worker.js';
import type { NotifyClientAccount } from '../../commerce/account-overview.js';

const quantity = z.number().int().min(1).max(100);
const input = z.object({ requestId:z.uuid(), operation:z.discriminatedUnion('kind', [
  z.object({kind:z.literal('buy'),giftId,quantity,price}).strict(),
  z.object({kind:z.literal('send'),giftId,characterId:z.uuid()}).strict(),
  z.object({kind:z.literal('buy-send'),giftId,characterId:z.uuid(),price}).strict(),
  z.object({kind:z.literal('buy-ticket'),quantity,price}).strict(),
  z.object({kind:z.literal('buy-chat'),stars:z.union([z.literal(10),z.literal(50),z.literal(100)])}).strict(),
]), privateMode:z.boolean().optional() }).strict();

/** 提供账号资产读取和有幂等保护的道具操作接口。 */
export function registerClientAssets(app:FastifyInstance,pool:pg.Pool,rateLimit:(key:string,limit:number,seconds:number)=>Promise<boolean>,queueUrl?:string,notify?:NotifyClientAccount) {
  let broker: ReturnType<typeof createQueueConnection> | undefined;
  app.addHook('onClose', async ()=>{ broker?.disconnect(); });
  app.get('/',async (request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const account = await readClientAccount(pool,request);
    if (!account) return reply.code(401).send(clientError(request,'signInRequired'));
    return {data:await readClientAssets(pool,account.id)};
  });
  app.post('/operations',{bodyLimit:2048},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    if (!isClientWriteOriginAllowed(request)) return reply.code(403).send(clientError(request,'invalidOrigin'));
    const account = await readClientAccount(pool,request);
    if (!account) return reply.code(401).send(clientError(request,'signInRequired'));
    const parsed=input.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send(clientError(request,'invalidRequest'));
    if (!await rateLimit('assets:'+account.id,30,60)) return reply.code(429).send(clientError(request,'chatBusy'));
    const {operation,requestId,privateMode}=parsed.data;
    try {
      const data=await performAssetOperation(pool,account.id,requestId,operation,chatLanguage(request.headers.language),privateMode);
      notify?.(account.id);
      if (queueUrl && 'characterId' in operation) {
        const connection = broker ??= createQueueConnection(queueUrl,'producer',true);
        const ready = connection.status === 'wait' ? connection.connect() : Promise.resolve();
        void ready.then(async()=>{
          if (data.message) {
            await connection.publish(CHAT_PENDING_CHANNEL,data.message.id);
          } else {
            await connection.publish(CHAT_READ_CHANNEL,account.id+':'+operation.characterId);
          }
        }).catch(()=>undefined);
      }
      return {data};
    } catch (error) {
      if (!(error instanceof AssetError)) throw error;
      return reply.code(409).send(clientError(request,error.code));
    }
  });
}
