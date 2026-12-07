import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import type { CommerceOrder } from '@aip/contracts';
import { z } from 'zod';
import { clientError } from '../../locales/client-errors.js';
import { isClientWriteOriginAllowed, readClientAccount } from '../user-management/client-auth.routes.js';
import { checkoutCommerce, CommerceError, orderColumns, submitCheckIn } from './commerce.service.js';
import { readClientAccountOverview, type NotifyClientAccount } from './account-overview.js';

const checkout = z.object({ requestId:z.uuid(),offerId:z.union([z.uuid(),z.string().regex(/^(plus|plusx5)-(1|3|12)$/)]),
  version:z.number().int().min(1).max(2147483647) }).strict();
const page = z.object({ page:z.coerce.number().int().min(1).max(100000).default(1) }).strict();

// 注册客户端套餐、订单、签到和模拟支付入口。
export function registerClientCommerce(app: FastifyInstance, pool: pg.Pool, rateLimit:(key:string,limit:number,seconds:number)=>Promise<boolean>, notify?:NotifyClientAccount) {
  app.addHook('onRequest', async (request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    if (request.method !== 'GET' && !isClientWriteOriginAllowed(request)) {
      return reply.code(403).send(clientError(request,'invalidOrigin'));
    }
  });
  app.get('/',async (request,reply)=>{
    const account = await readClientAccount(pool,request);
    if (!account) return reply.code(401).send(clientError(request,'signInRequired'));
    return { data:(await readClientAccountOverview(pool,account.id)).overview };
  });
  app.get('/orders',async (request,reply)=>{
    const account = await readClientAccount(pool,request);
    if (!account) return reply.code(401).send(clientError(request,'signInRequired'));
    const parsed=page.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send(clientError(request,'invalidPage'));
    const size=15;
    const { rows }=await pool.query<CommerceOrder>(`
      select ${orderColumns} from commerce_orders o where o.user_id=$1
      order by o.paid_at desc,o.id desc limit $2 offset $3
    `, [account.id,size+1,(parsed.data.page-1)*size]);
    return { data:rows.slice(0,size),pagination:{ hasNext:rows.length>size } };
  });
  app.post('/checkout',{bodyLimit:1024},async (request,reply)=>{
    const account = await readClientAccount(pool,request);
    if (!account) return reply.code(401).send(clientError(request,'signInRequired'));
    const parsed=checkout.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send(clientError(request,'invalidRequest'));
    if (!await rateLimit('checkout:'+account.id,15,60)) return reply.code(429).send(clientError(request,'chatBusy'));
    try {
      const data=await checkoutCommerce(pool,account.id,parsed.data);
      notify?.(account.id);
      return {data};
    }
    catch (error) {
      if (!(error instanceof CommerceError)) throw error;
      return reply.code(error.code==='checkoutUnavailable'||error.code==='accountUnavailable'?403:409).send(clientError(request,error.code));
    }
  });
  app.post('/check-in',{bodyLimit:1024},async (request,reply)=>{
    const account = await readClientAccount(pool,request);
    if (!account) return reply.code(401).send(clientError(request,'signInRequired'));
    if (!await rateLimit('check-in:'+account.id,15,60)) return reply.code(429).send(clientError(request,'chatBusy'));
    try {
      const data=await submitCheckIn(pool,account.id);
      notify?.(account.id);
      return {data};
    }
    catch (error) {
      if (!(error instanceof CommerceError)) throw error;
      return reply.code(403).send(clientError(request,error.code));
    }
  });
}
