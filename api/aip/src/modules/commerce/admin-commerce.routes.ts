import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import type { CommerceOrder, ManagedCommerceOrder, MembershipPackage, RechargePackage } from '@aip/contracts';
import { z } from 'zod';
import { adminActor, AdminOperationError, runAdminOperation } from '../administration/admin-operation.js';
import { modelIdSchema, readModelSettings } from '../ai/text/ai-service.js';
import { type NotifyClientAccount } from './account-overview.js';
import { CommerceError, grantAdminCommerce, membershipColumns, orderColumns, readMembershipBenefits, rechargeColumns, simulationAvailable } from './commerce.service.js';

const version=z.number().int().min(1).max(2147483646);
const cents=z.number().int().min(1).max(10000000);
const periods=z.union([z.literal(1),z.literal(3),z.literal(12)]);
const starAmount=z.number().int().min(1).max(1000000);
const recharge=z.object({id:z.uuid().optional(),name:z.string().trim().min(1).max(40),priceCents:cents,
  stars:starAmount,enabled:z.boolean(),version:version.optional()}).strict()
  .refine(item=>Boolean(item.id)===Boolean(item.version));
const membership=z.object({months:periods,
  plusPriceCents:cents,plusx5PriceCents:cents,version}).strict();
const benefits=z.object({dailyChats:z.number().int().min(0).max(10000),version}).strict();
const routing=z.object({ordinaryModelId:modelIdSchema.nullable(),version}).strict();
const orders=z.object({page:z.coerce.number().int().min(1).max(100000).default(1),
  pageSize:z.coerce.number().int().min(1).max(100).default(20),payment:z.enum(['','admin','simulation']).default(''),
  kind:z.enum(['','recharge','membership']).default(''),keyword:z.string().trim().max(254).default('')}).strict();
const grantFields={ requestId:z.uuid(),reason:z.string().trim().min(1).max(200) };
const grant=z.discriminatedUnion('kind',[
  z.strictObject({...grantFields,kind:z.literal('recharge'),stars:starAmount}),
  z.strictObject({...grantFields,kind:z.literal('membership'),tier:z.enum(['plus','plusx5']),months:periods}),
]);

const orderIdentity = 'o.user_id as "userId",u.email,p.nickname';

// 注册后台手动充值开通、商品配置及订单查询入口。
export function registerAdminCommerce(app: FastifyInstance, pool: pg.Pool, notify?:NotifyClientAccount) {
  app.post('/users/:id/commerce-grants',{config:{permission:'commerce.grant'},bodyLimit:2048},async(request,reply)=>{
    const params=z.object({id:z.uuid()}).safeParse(request.params);
    const parsed=grant.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({error:{message:'请检查账号、发放内容和操作原因'}});
    const userId=params.data.id;
    const input=parsed.data;
    const actor=adminActor(request);
    try {
      const {order,created}=await runAdminOperation<{order:CommerceOrder;created:boolean}>(pool,actor,{
        lock:'user:'+userId,permission:'commerce.grant',security:true,
        action:input.kind==='recharge'?'commerce.user.recharge':'commerce.user.membership',
        // 只有实际入账才记录审计，目标为可查阅的订单号。
        target:result=>result.created?result.order.id:null,
      },db=>grantAdminCommerce(db,userId,input,actor.id));
      if(created)notify?.(userId);
      return {data:order};
    } catch(error) {
      if (!(error instanceof CommerceError)) throw error;
      if (error.code==='accountUnavailable') throw new AdminOperationError(409,'账号不存在或已封禁');
      if (error.code==='offerChanged') throw new AdminOperationError(409,'该会员套餐不可用');
      throw new AdminOperationError(409,'该操作已用于其他订单，请刷新后重试');
    }
  });
  app.get('/commerce/recharge-packages',{config:{permission:'commerce.read'}},async ()=>{
    const { rows }=await pool.query<RechargePackage>('select '+rechargeColumns+' from recharge_packages order by stars,id');
    return {data:rows};
  });
  app.post('/commerce/recharge-packages',{config:{permission:'commerce.write'},bodyLimit:2048},async (request,reply)=>{
    const parsed=recharge.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({error:{message:'请检查套餐名称、价格和星币数量'}});
    const item=parsed.data;
    const id=item.id??randomUUID();
    await runAdminOperation(pool,adminActor(request),{lock:'commerce:recharge:'+id,permission:'commerce.write',
      security:true,action:item.id?'commerce.recharge.update':'commerce.recharge.create',target:id},async db=>{
      const params=[id,item.name,item.priceCents,item.stars,item.enabled];
      if (!item.id) {
        await db.query('insert into recharge_packages(id,name,price_cents,stars,enabled) values ($1,$2,$3,$4,$5)',params);
        return;
      }
      const updated=await db.query(`
        update recharge_packages set name=$2,price_cents=$3,stars=$4,enabled=$5,version=version+1 where id=$1 and version=$6
      `,[...params,item.version]);
      if (updated.rowCount!==1) throw new AdminOperationError(409,'套餐已变更，请刷新后重试');
    });
    return {data:{id}};
  });
  app.get('/commerce/membership-packages',{config:{permission:'commerce.read'}},async ()=>{
    const {rows}=await pool.query<MembershipPackage>('select '+membershipColumns+' from membership_packages order by months');
    return {data:{packages:rows}};
  });
  app.get('/commerce/membership-benefits',{config:{permission:'commerce.read'}},async ()=>{
    const [current,route,settings]=await Promise.all([
      readMembershipBenefits(pool),
      pool.query<{ordinaryModelId:string|null;version:number}>('select ordinary_model_id as "ordinaryModelId",version from membership_routing where id=\'chat\''),
      readModelSettings(pool),
    ]);
    return {data:{benefits:current,routing:route.rows[0],
      models:settings.models.filter(model=>!model.priorityOnly&&model.enabled&&model.configured).map(({id,model,provider})=>({id,model,provider}))}};
  });
  app.post('/commerce/membership-packages',{config:{permission:'commerce.write'},bodyLimit:2048},async(request,reply)=>{
    const parsed=membership.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({error:{message:'请检查会员套餐价格'}});
    const item=parsed.data;
    await runAdminOperation(pool,adminActor(request),{lock:'commerce:membership:'+item.months,permission:'commerce.write',
      security:true,action:'commerce.membership.update',target:String(item.months)},async db=>{
      const updated=await db.query(`
        update membership_packages set plus_price_cents=$2,plus_x5_price_cents=$3,version=version+1
        where months=$1 and version=$4
      `,[item.months,item.plusPriceCents,item.plusx5PriceCents,item.version]);
      if (updated.rowCount!==1) throw new AdminOperationError(409,'会员配置已变更，请刷新后重试');
    });
    return {data:{months:item.months}};
  });
  app.post('/commerce/membership-benefits',{config:{permission:'commerce.write'},bodyLimit:1024},async(request,reply)=>{
    const parsed=benefits.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({error:{message:'请填写有效的每日聊天额度'}});
    const {dailyChats,version:revision}=parsed.data;
    await runAdminOperation(pool,adminActor(request),{lock:'commerce:membership-benefits',permission:'commerce.write',
      security:true,action:'commerce.membership.benefits',target:'default'},async db=>{
      // 与结算共用套餐行锁，换权益时一并使旧报价失效。
      await db.query('update membership_packages set version=version+1');
      const updated=await db.query("update membership_benefits set daily_chats=$1,version=version+1 where id='default' and version=$2",
        [dailyChats,revision]);
      if(updated.rowCount!==1) throw new AdminOperationError(409,'会员权益已变更，请刷新后重试');
    });
    return {data:{dailyChats,version:revision+1}};
  });
  app.post('/commerce/membership-routing',{config:{permission:'commerce.write'},bodyLimit:1024},async(request,reply)=>{
    const parsed=routing.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({error:{message:'请选择有效的模型'}});
    const {ordinaryModelId,version:revision}=parsed.data;
    await runAdminOperation(pool,adminActor(request),{lock:'ai-settings:chat',permission:'commerce.write',
      security:true,action:'commerce.membership.routing',target:ordinaryModelId??'default'},async db=>{
      if (ordinaryModelId) {
        const enabled=await db.query(`
          select 1 from ai_settings s cross join lateral jsonb_array_elements(s.models) m
          join ai_connections k on k.id=coalesce(m->>'provider','openai')||':'||coalesce(m->>'id','legacy-'||(m->>'model'))
          where s.id='chat' and coalesce(m->>'id','legacy-'||(m->>'model'))=$1 and m->>'enabled'='true' and (m->>'priorityOnly') is distinct from 'true'
        `,[ordinaryModelId]);
        if (enabled.rowCount!==1) throw new AdminOperationError(409,'模型已停用或未配置，请刷新后重试');
      }
      const updated=await db.query("update membership_routing set ordinary_model_id=$1,version=version+1 where id='chat' and version=$2",[ordinaryModelId,revision]);
      if (updated.rowCount!==1) throw new AdminOperationError(409,'模型设置已变更，请刷新后重试');
    });
    return {data:{ordinaryModelId,version:revision+1}};
  });
  app.get('/commerce/orders',{config:{permission:'commerce.orders'}},async(request,reply)=>{
    const parsed=orders.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({error:{message:'请检查订单筛选或分页参数'}});
    const {page,pageSize,kind,keyword,payment}=parsed.data;
    const where=`from commerce_orders o left join users u on u.id=o.user_id
      where ($1='' or o.kind=$1) and ($2='' or o.id=$3::uuid or o.user_id=$3::uuid or u.email=$2) and ($4='' or o.payment=$4)`;
    const uuid=z.uuid().safeParse(keyword);
    const filters=[kind,keyword,uuid.success?uuid.data:null,payment];
    const [count,rows]=await Promise.all([
      pool.query<{total:number}>('select count(*)::int as total '+where,filters),
      pool.query<ManagedCommerceOrder>(`
        select ${orderColumns},o.user_id as "userId",u.email,null::text as nickname ${where}
        order by o.paid_at desc,o.id desc limit $5 offset $6
      `,[...filters,pageSize,(page-1)*pageSize]),
    ]);
    return {data:rows.rows,pagination:{page,pageSize,total:count.rows[0]!.total},summary:{simulationEnabled:simulationAvailable()?1:0}};
  });
  app.get('/commerce/orders/:id',{config:{permission:'commerce.orders'}},async(request,reply)=>{
    const id=z.object({id:z.uuid()}).safeParse(request.params);
    if (!id.success) return reply.code(400).send({error:{message:'订单编号无效'}});
    const data=(await pool.query<ManagedCommerceOrder>(`
      select ${orderColumns},${orderIdentity},o.quote->'adminGrant'->>'reason' as reason,
        coalesce(a.display_name,a.username,o.quote->'adminGrant'->>'actorId') as operator
      from commerce_orders o left join users u on u.id=o.user_id
      left join user_profiles p on p.user_id=o.user_id
      left join admin_users a on a.id::text=o.quote->'adminGrant'->>'actorId' where o.id=$1
    `,[id.data.id])).rows[0];
    if (!data) return reply.code(404).send({error:{message:'订单不存在'}});
    return {data};
  });
}
