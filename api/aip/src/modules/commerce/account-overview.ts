import type pg from 'pg';
import type { ClientAccountOverview, ClientAccountRealtimeState, ClientLocale, MembershipTerm } from '@aip/contracts';
import { readClientAssets, readClientBalances } from '../chat/assets/chat-assets.js';
import { readPendingMarketRequests } from '../market/market.service.js';
import { readChatAllowance } from './commerce-account.js';
import { readClientCommerce, readCommerceMembership } from './commerce.service.js';

export const CLIENT_ACCOUNT_CHANNEL='aip:client:account';
export type NotifyClientAccount=(userId: string)=>void;

// 在同一快照读取权益并确定自然日或会员期限的下一次刷新时间。
async function readSnapshot<T extends {membership:MembershipTerm|null;upcoming:MembershipTerm[];trialEndsAt:string|null}>(
  pool: pg.Pool, userId: string, read: (db:pg.PoolClient,at:number)=>Promise<T>,
) {
  const db=await pool.connect();
  try {
    await db.query('begin isolation level repeatable read read only');
    const {rows:[clock]}=await db.query<{as_of:string;local_day:string;next_day:Date;zone:string;language:ClientLocale|null;version:number}>(`
      select zone,language,version,to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as as_of,
        (now() at time zone zone)::date::text as local_day,
        (((now() at time zone zone)::date+1)::timestamp at time zone zone) as next_day
      from (
        select coalesce(preference.timezone,'Asia/Shanghai') as zone,preference.language,coalesce(u.version,1) as version
        from users u left join lateral (select timezone,language from user_preferences where user_id=$1 limit 1) preference on true
        where u.id=$1
      ) timezone
    `,[userId]);
    const now=Date.parse(clock!.as_of);
    const commerce=await read(db,now);
    const marketPendingRequests=await readPendingMarketRequests(db,userId);
    const boundaries=[commerce.membership?.endAt,commerce.upcoming[0]?.startAt,commerce.trialEndsAt,clock!.next_day];
    const refreshAt=Math.min(...boundaries.filter(value=>value!=null).map(value=>new Date(value).getTime()).filter(value=>value>now));
    await db.query('commit');
    const languagePreference=clock!.language ? {language:clock!.language,languageRevision:clock!.version} : undefined;
    return {overview:{...commerce,marketPendingRequests,languagePreference,asOf:clock!.as_of,localDay:clock!.local_day,timezone:clock!.zone},refreshIn:refreshAt-now};
  } catch (error) { await db.query('rollback'); throw error; }
  finally { db.release(); }
}

// 供 HTTP 读取完整账号概览、已上架套餐和礼物背包。
export async function readClientAccountOverview(pool:pg.Pool,userId:string):Promise<{overview:ClientAccountOverview}> {
  return readSnapshot(pool,userId,async (db,at)=>({
    ...await readClientCommerce(db,userId,at),
    assets:await readClientAssets(db,userId),
  }));
}

// 供实时通知读取余额、聊天额度和当前会员，无需读取商品目录。
export async function readClientAccountRealtimeState(pool:pg.Pool,userId:string):Promise<{state:ClientAccountRealtimeState;refreshIn:number}> {
  const {overview:{upcoming:_,timezone:_timezone,...state},refreshIn}=await readSnapshot(pool,userId,async (db,at)=>({
    ...await readCommerceMembership(db,userId,at),
    quota:await readChatAllowance(db,userId),
    assets:await readClientBalances(db,userId),
  }));
  return {state,refreshIn};
}
