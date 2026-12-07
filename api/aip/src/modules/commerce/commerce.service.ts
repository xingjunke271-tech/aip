import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { AdminCommerceGrant, ClientCommerce, CommerceOffer, CommerceOrder, MembershipBenefits, MembershipPackage, MembershipTerm, RechargePackage } from '@aip/contracts';
import { claimCheckIn, lockCommerceAccount, memberTermColumns, readDailyAccountBenefits, readMembershipTerms, readTrialEnd } from './commerce-account.js';

type Queryable = Pick<pg.Pool,'query'>;
type Checkout = { requestId: string; offerId: string; version: number };
// 客户端订单只返回商品快照，剔除经办人和内部原因。
export const orderColumns = `o.id,o.kind,o.status,o.payment,o.quote-'adminGrant' as quote,o.term,o.paid_at as "paidAt"`;
export const rechargeColumns = 'id,name,price_cents as "priceCents",stars,enabled,version';
export const membershipColumns = `months,plus_price_cents as "plusPriceCents",plus_x5_price_cents as "plusx5PriceCents",
  enabled,version`;
const periodNames = {1:'月卡',3:'季卡',12:'年卡'};
type AdminGrantMetadata = { actorId: string; reason: string };

export class CommerceError extends Error {
  // 将交易错误交给接口翻译。
  constructor(public readonly code: 'checkoutUnavailable'|'offerChanged'|'orderConflict'|'accountUnavailable') { super(code); }
}

// 仅在开发和测试环境允许模拟支付。
export function simulationAvailable() {
  return process.env.NODE_ENV !== 'production' && process.env.ENABLE_SIMULATED_PAYMENTS !== 'false';
}

function rechargeOffer(row: RechargePackage): CommerceOffer {
  return { id:row.id,name:row.name,priceCents:row.priceCents,stars:row.stars,version:row.version };
}

function memberOffers(row: MembershipPackage, dailyChats: number): CommerceOffer[] {
  return (['plus','plusx5'] as const).map(tier => {
    const x5 = tier === 'plusx5';
    return { id:`${tier}-${row.months}`,name:`${x5?'PLUS ×5':'PLUS'} ${periodNames[row.months]}`,
      tier,months:row.months,priceCents:x5?row.plusx5PriceCents:row.plusPriceCents,version:row.version,
      dailyChats:dailyChats*(x5?5:1),checkInTickets:x5?10:2 };
  });
}

// 读取所有会员周期共用的聊天额度配置。
export async function readMembershipBenefits(db: Queryable): Promise<MembershipBenefits> {
  const {rows}=await db.query<MembershipBenefits>(
    "select daily_chats as \"dailyChats\",version from membership_benefits where id='default' limit 2",
  );
  if (rows.length!==1) throw new Error('Invalid membership benefits configuration');
  return rows[0]!;
}

function currentTerm(terms: MembershipTerm[], at = Date.now()) {
  return terms.find(term=>new Date(term.startAt).getTime() <= at && new Date(term.endAt).getTime() > at) ?? null;
}

// 读取当前会员、体验期和已排期的期限。
export async function readCommerceMembership(db: Queryable, userId: string, at: number) {
  const terms=await readMembershipTerms(db,userId);
  const membership = currentTerm(terms,at);
  return {membership,upcoming:terms.filter(term=>term!==membership),trialEndsAt:membership?null:await readTrialEnd(db,userId)};
}

// 读取已上架套餐、账号会员状态、聊天余额与签到奖励。
export async function readClientCommerce(db: Queryable, userId: string, at: number): Promise<ClientCommerce> {
  const recharge=await db.query<RechargePackage>('select '+rechargeColumns+' from recharge_packages where enabled order by stars,id');
  const plans=await db.query<MembershipPackage>('select '+membershipColumns+' from membership_packages where enabled order by months');
  const benefits=await readMembershipBenefits(db);
  const membership=await readCommerceMembership(db,userId,at);
  return { checkoutEnabled:simulationAvailable(),
    offers:[...recharge.rows.map(rechargeOffer),...plans.rows.flatMap(row=>memberOffers(row,benefits.dailyChats))],...membership,
    ...await readDailyAccountBenefits(db,userId,membership.membership) };
}

// 在已持有账号业务锁时确认结算对象仍可用。
async function requireActiveAccount(db: pg.PoolClient, userId: string) {
  const active = await db.query("select id from users where id=$1 and status='active' for share",[userId]);
  if (active.rowCount !== 1) throw new CommerceError('accountUnavailable');
}

async function readNewOffer(db: pg.PoolClient, offerId: string) {
  const member = /^(plus|plusx5)-(1|3|12)$/.exec(offerId);
  if (member) {
    // 先锁住套餐版本，确保权益修改与报价切换同时生效。
    const row = (await db.query<MembershipPackage>('select '+membershipColumns+' from membership_packages where months=$1 and enabled for share',[member[2]])).rows[0];
    if (!row) return;
    const benefits=await readMembershipBenefits(db);
    return memberOffers(row,benefits.dailyChats).find(offer=>offer.id===offerId);
  }
  const row = (await db.query<RechargePackage>('select '+rechargeColumns+' from recharge_packages where id=$1 and enabled for share',[offerId])).rows[0];
  return row && rechargeOffer(row);
}

// 在用户锁内安排新会员期限，PLUS ×5 插在尚未使用的 PLUS 时段之前。
async function appendTerm(db: pg.PoolClient, userId: string, orderId: string, offer: CommerceOffer) {
  const term = (await db.query<MembershipTerm>(`
    with term_window as (
      select greatest(clock_timestamp(),(select max(end_at) from membership_terms where user_id=$1
        and ($3<>'plusx5' or tier='plusx5'))) as starts,
        coalesce((select timezone from user_preferences where user_id=$1 limit 1),'Asia/Shanghai') as zone
    ), duration as (
      select starts,((starts at time zone zone)+make_interval(months=>$4)) at time zone zone as ends from term_window
    ), remaining_plus as materialized (
      select m.ctid as row_id,m.order_id,m.months,m.start_at,m.end_at,m.daily_chats,m.check_in_tickets,
        d.starts,d.ends,make_interval(secs=>extract(epoch from d.ends-d.starts)::double precision) as delay
      from membership_terms m cross join duration d
      where $3='plusx5' and m.user_id=$1 and m.tier='plus' and m.end_at>d.starts
    ), shift_plus as (
      update membership_terms m
      set start_at=case when p.start_at<p.starts then p.start_at else p.start_at+p.delay end,
        end_at=case when p.start_at<p.starts then p.starts else p.end_at+p.delay end
      from remaining_plus p where m.ctid=p.row_id
      returning p.order_id,p.months,p.start_at,p.end_at,p.daily_chats,p.check_in_tickets,p.starts,p.ends,p.delay
    ), resume_plus as (
      insert into membership_terms(order_id,user_id,tier,months,start_at,end_at,daily_chats,check_in_tickets)
      select order_id,$1,'plus',months,ends,end_at+delay,daily_chats,check_in_tickets
      from shift_plus where start_at<starts
    )
    insert into membership_terms(order_id,user_id,tier,months,start_at,end_at,daily_chats,check_in_tickets)
    select $2,$1,$3,$4,starts,ends,$5,$6 from duration returning ${memberTermColumns}
  `, [userId,orderId,offer.tier,offer.months,offer.dailyChats,offer.checkInTickets])).rows[0]!;
  return term;
}

// 同一事务内完成到账或追加会员时段，并保存订单快照。
async function settleOrder(db:pg.PoolClient,userId:string,requestId:string,offer:CommerceOffer,adminGrant?:AdminGrantMetadata) {
  const id = randomUUID();
  let term: MembershipTerm | null = null;
  if (offer.stars !== undefined) {
    const updated = await db.query('update user_asset_balances set paid=coalesce(paid,0)+$2 where user_id=$1',[userId,offer.stars]);
    if (updated.rowCount === 0) {
      await db.query('insert into user_asset_balances(user_id,gifted,paid,withdrawable,tickets) values ($1,0,$2,0,0)',[userId,offer.stars]);
    } else if (updated.rowCount !== 1) throw new Error('Invalid account balance record');
  } else {
    term = await appendTerm(db,userId,id,offer);
  }
  const {rows} = await db.query<CommerceOrder>(`
    insert into commerce_orders as o(id,user_id,request_id,kind,payment,status,quote,term,paid_at)
    values ($1,$2,$3,$4,$7,'paid',$5,$6,clock_timestamp()) returning ${orderColumns}
  `, [id,userId,requestId,term?'membership':'recharge',JSON.stringify({...offer,adminGrant}),term?JSON.stringify(term):null,adminGrant?'admin':'simulation']);
  return rows[0]!;
}

// 在后台事务持有账号业务锁时充值或开通会员，同一操作重试只返回原订单。
export async function grantAdminCommerce(db:pg.PoolClient,userId:string,input:AdminCommerceGrant,actorId:string) {
  const offerId = input.kind==='membership' ? `${input.tier}-${input.months}` : 'admin-recharge';
  const {rows} = await db.query<CommerceOrder & {adminGrant:AdminGrantMetadata|null}>(`
    select ${orderColumns},o.quote->'adminGrant' as "adminGrant"
    from commerce_orders o where o.user_id=$1 and o.request_id=$2
  `,[userId,input.requestId]);
  if (rows.length>1) throw new CommerceError('orderConflict');
  const existing=rows[0];
  if (existing) {
    const {adminGrant,...order}=existing;
    if (order.payment!=='admin' || order.quote.id!==offerId || adminGrant?.actorId!==actorId || adminGrant.reason!==input.reason
      || (input.kind==='recharge' && order.quote.stars!==input.stars)) throw new CommerceError('orderConflict');
    return {order,created:false};
  }
  await requireActiveAccount(db,userId);
  const offer:CommerceOffer|undefined = input.kind==='recharge'
    ? {id:offerId,name:'后台星币充值',priceCents:0,stars:input.stars,version:1}
    : await readNewOffer(db,offerId);
  if (!offer) throw new CommerceError('offerChanged');
  const order=await settleOrder(db,userId,input.requestId,{...offer,priceCents:0},{actorId,reason:input.reason});
  return {order,created:true};
}

// 用已发布的商品报价完成一次模拟支付，订单与星币或会员权益同时入库。
export async function checkoutCommerce(pool: pg.Pool, userId: string, input: Checkout): Promise<CommerceOrder> {
  if (!simulationAvailable()) throw new CommerceError('checkoutUnavailable');
  const db = await pool.connect();
  try {
    await db.query('begin');
    await lockCommerceAccount(db,userId);
    await requireActiveAccount(db,userId);
    const existing = (await db.query<CommerceOrder>(`
      select ${orderColumns} from commerce_orders o where o.user_id=$1 and o.request_id=$2
    `, [userId,input.requestId])).rows[0];
    if (existing) {
      if (existing.payment !== 'simulation' || existing.quote.id !== input.offerId || existing.quote.version !== input.version) throw new CommerceError('orderConflict');
      await db.query('commit');
      return existing;
    }
    const offer = await readNewOffer(db,input.offerId);
    if (!offer || offer.version !== input.version) throw new CommerceError('offerChanged');
    const data = await settleOrder(db,userId,input.requestId,offer);
    await db.query('commit');
    return data;
  } catch (error) { await db.query('rollback'); throw error; }
  finally { db.release(); }
}

// 领取或补领当日签到，发放记录和资产使用同一个用户事务锁。
export async function submitCheckIn(pool: pg.Pool, userId: string) {
  const db = await pool.connect();
  try {
    await db.query('begin');
    await lockCommerceAccount(db,userId);
    await requireActiveAccount(db,userId);
    const status = await claimCheckIn(db,userId,currentTerm(await readMembershipTerms(db,userId)));
    await db.query('commit');
    return status;
  } catch (error) { await db.query('rollback'); throw error; }
  finally { db.release(); }
}
