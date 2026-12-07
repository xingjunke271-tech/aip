import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { ClientLocale, ClientMarketAction, ClientMarketFilter, ClientMarketOffer } from '@aip/contracts';
import { lockCommerceAccount } from '../commerce/commerce-account.js';
import { publishedCharacterCoverUrl,publishedCoverFileSql,publishedCoverJoin,type PublishedCoverFile } from '../character/character-publication.js';
import type { createStorageRegistry } from '../file/storage.js';
import { marketMembershipSql } from './market-access.js';

type OfferRow = {
  id:string; character_id:string; seller_id:string; buyer_id:string|null;
  kind:ClientMarketOffer['kind']; status:ClientMarketOffer['status']; price:number|null;
};
type Receipt = { offerId:string; characterId:string; notifyUsers:string[]; changedAccess:boolean };
type MarketErrorCode = 'marketMemberRequired'|'marketSellerRequired'|'marketUnavailable'|'marketBalanceLow'|'requestConflict';
export class MarketError extends Error {
  /** 返回可本地化的市场操作错误。 */
  constructor(readonly code:MarketErrorCode) { super(code); }
}
const pageSize=24;
const openOffer = "o.status in ('open','pending','accepted')";
const offerColumns='id,character_id,seller_id,buyer_id,kind,status,price';

// 统计当前账号收到且尚待处理的购买申请。
export async function readPendingMarketRequests(db: Pick<pg.Pool,'query'>, userId:string) {
  const {rows:[result]}=await db.query<{count:number}>(`
    select count(*)::int as count from character_market_offers
    where seller_id=$1 and kind='request' and status='pending'
  `,[userId]);
  return result!.count;
}

/** 返回当前账号的会员资格、分类挂牌及可以管理的交易记录。 */
export async function readMarket(pool:pg.Pool,user:string,query:{view:'market'|'mine';page:number;kind:ClientMarketFilter;language:ClientLocale},
  storage:ReturnType<typeof createStorageRegistry>,resourceDomain:string) {
  const {view,page,kind,language}=query;
  const {rows:[membership]}=await pool.query<{member:boolean;seller:boolean}>(
    `select ${marketMembershipSql('$1')} as member,${marketMembershipSql('$1',true)} as seller`,[user]);
  if (view==='market' && !membership!.member) return {data:[],pagination:{nextPage:null},...membership!};
  const where=view==='mine'
    ? '(o.seller_id=$1 or o.buyer_id=$1)'
    : `o.status='open' and o.kind in ('sale','share') and c.status='published'
      and c.published_data is not null and c.private_owner_id=o.seller_id
      and exists(select 1 from users u where u.id=o.seller_id and u.status='active')
      and ${marketMembershipSql('o.seller_id',true)}`;
  const {rows}=await pool.query<OfferRow&{mine:boolean;name:string;occupation:string;signature:string;note:string|null;cover:PublishedCoverFile|null;updatedAt:string}>(`
    select o.id,o.character_id,o.kind,o.status,o.note,o.price,(o.seller_id=$1) as mine,
      coalesce(c.published_data->>'name',c.name,'') as name,
      coalesce(nullif(c.published_data->'translations'->'locales'->($5::text)->>'occupation',''),c.published_data->>'occupation','') as occupation,
      coalesce(nullif(c.published_data->'translations'->'locales'->($5::text)->>'signature',''),c.published_data->>'signature','') as signature,
      ${publishedCoverFileSql} as cover,o.updated_at as "updatedAt"
    from character_market_offers o join characters c on c.id=o.character_id ${publishedCoverJoin}
    where ${where} and ($4::text='all' or o.kind=$4) order by o.updated_at desc,o.id desc limit $2 offset $3
  `,[user,pageSize+1,(page-1)*pageSize,view==='market'?kind:'all',language]);
  return {data:rows.slice(0,pageSize).map((o):ClientMarketOffer=>({
    id:o.id,characterId:o.character_id,name:o.name,coverUrl:publishedCharacterCoverUrl(o.character_id,o.cover,storage,resourceDomain),
    occupation:o.occupation,signature:o.signature,
    kind:o.kind,status:o.status,note:o.note,price:o.price,mine:o.mine,updatedAt:o.updatedAt,
  })),pagination:{nextPage:rows.length>pageSize&&page<10000?page+1:null},...membership!};
}

// 在持有双方账号锁与角色锁时逐项记账，赠送余额不参与。
async function settleTrade(db:pg.PoolClient,offer:OfferRow,buyer:string,requestId:string) {
  if (!offer.price || offer.price<1) throw new MarketError('marketUnavailable');
  const {rows:[balance]}=await db.query<{paid:number;withdrawable:number}>(
    'select paid,withdrawable from user_asset_balances where user_id=$1',[buyer]);
  const paid=Math.min(Math.max(0,balance?.paid??0),offer.price);
  const withdrawable=offer.price-paid;
  if (withdrawable>(balance?.withdrawable??0)) throw new MarketError('marketBalanceLow');
  const debit=await db.query(`update user_asset_balances set paid=coalesce(paid,0)-$2,withdrawable=coalesce(withdrawable,0)-$3
    where user_id=$1 and coalesce(paid,0)>=$2 and coalesce(withdrawable,0)>=$3`,[buyer,paid,withdrawable]);
  if (debit.rowCount!==1) throw new MarketError('marketBalanceLow');
  const credit=await db.query('update user_asset_balances set withdrawable=coalesce(withdrawable,0)+$2 where user_id=$1',[offer.seller_id,offer.price]);
  if (!credit.rowCount) await db.query('insert into user_asset_balances(user_id,gifted,paid,withdrawable,tickets) values($1,0,0,$2,0)',[offer.seller_id,offer.price]);
  const changed=await db.query('update characters set private_owner_id=$2 where id=$1 and private_owner_id=$3',
    [offer.character_id,buyer,offer.seller_id]);
  if (changed.rowCount!==1) throw new MarketError('marketUnavailable');
  await db.query("update character_market_offers set status='sold',buyer_id=$2,updated_at=now() where id=$1",[offer.id,buyer]);
  const expired=await db.query<{buyer_id:string|null}>(`update character_market_offers o set status='expired',updated_at=now()
    where o.character_id=$1 and o.id<>$2 and ${openOffer} returning buyer_id`,[offer.character_id,offer.id]);
  const trade={offerId:offer.id,characterId:offer.character_id,buyer,seller:offer.seller_id,price:offer.price,sources:{paid,withdrawable},requestId};
  await db.query(`insert into user_asset_operations(user_id,request_id,kind,input,result)
    values($1,$2,'market-sale',$3,$3)`,[offer.seller_id,randomUUID(),trade]);
  return {trade,expiredBuyers:expired.rows.flatMap(row=>row.buyer_id?[row.buyer_id]:[])};
}

/** 执行挂牌、申请、共享加入或成交，在同一事务记录幂等结果。 */
export async function applyMarketAction(pool:pg.Pool,user:string,requestId:string,action:ClientMarketAction) {
  const db=await pool.connect();
  try {
    await db.query('begin');
    const lookup='offerId' in action ? (await db.query<OfferRow>(
      `select ${offerColumns} from character_market_offers where id=$1`,[action.offerId])).rows[0] : undefined;
    const characterId='characterId' in action ? action.characterId : lookup?.character_id;
    const accounts=action.kind==='buy' && lookup?.seller_id ? [...new Set([user,lookup.seller_id])].sort() : [user];
    for(const account of accounts) await lockCommerceAccount(db,account);
    const old=(await db.query<{same:boolean;result:Receipt}>(`select input=$3::jsonb and kind='market-action' as same,result
      from user_asset_operations where user_id=$1 and request_id=$2`,[user,requestId,action])).rows[0];
    if(old){
      if(!old.same)throw new MarketError('requestConflict');
      await db.query('commit');
      return old.result;
    }
    if(!characterId)throw new MarketError('marketUnavailable');
    if(action.kind==='buy'||action.kind==='list'||action.kind==='withdraw'){
      await db.query("select pg_advisory_xact_lock(hashtextextended('ai-admission:chat',0))");
    }
    const {rows:[role]}=await db.query<{owner:string;published:boolean;member:boolean;seller:boolean;ownerEligible:boolean}>(`
      select c.private_owner_id as owner,(c.status='published' and c.published_data is not null) as published,
        ${marketMembershipSql('$2')} as member,${marketMembershipSql('$2',true)} as seller,
        (${marketMembershipSql('c.private_owner_id',true)}
          and exists(select 1 from users u where u.id=c.private_owner_id and u.status='active')) as "ownerEligible"
      from characters c where c.id=$1 and exists(select 1 from users actor where actor.id=$2 and actor.status='active')
      for update of c
    `,[characterId,user]);
    if(!role?.owner)throw new MarketError('marketUnavailable');
    const offer=lookup ? (await db.query<OfferRow>(`select ${offerColumns} from character_market_offers where id=$1`,[lookup.id])).rows[0] : undefined;
    let offerId:string;
    let settlement:Awaited<ReturnType<typeof settleTrade>>|undefined;
    let changedAccess=false;
    if ('characterId' in action) {
      if(!role.published)throw new MarketError('marketUnavailable');
      const request=action.kind==='request';
      if(request){
        if(!role.member)throw new MarketError('marketMemberRequired');
        if(role.owner===user)throw new MarketError('marketUnavailable');
      }else{
        if(role.owner!==user)throw new MarketError('marketUnavailable');
        if(!role.seller)throw new MarketError('marketSellerRequired');
      }
      const conflicts=await db.query(`select 1 from character_market_offers o where o.character_id=$1 and o.seller_id=$2
        and ${openOffer} and (case when $3::uuid is null then o.kind in ('sale','share') else o.kind='request' and o.buyer_id=$3 end)`,
        [characterId,role.owner,request?user:null]);
      if(conflicts.rowCount)throw new MarketError('marketUnavailable');
      offerId=randomUUID();
      await db.query(`insert into character_market_offers(id,character_id,seller_id,buyer_id,kind,status,price,note)
        values($1,$2,$3,$4,$5,$6,$7,$8)`,[offerId,characterId,role.owner,request?user:null,
        action.kind==='list'?'sale':action.kind,request?'pending':'open','price'in action?action.price:null,request?action.note:null]);
    } else {
      if(!offer||offer.seller_id!==role.owner)throw new MarketError('marketUnavailable');
      offerId=offer.id;
      const seller=offer.seller_id===user;
      const buyer=offer.buyer_id===user;
      let status:ClientMarketOffer['status']|undefined;
      switch(action.kind){
        case 'withdraw':
          if(seller&&offer.kind!=='request'&&offer.status==='open'){status='withdrawn';changedAccess=offer.kind==='share';}
          break;
        case 'cancel':
          if(buyer&&offer.kind==='request'&&['pending','accepted'].includes(offer.status))status='cancelled';
          break;
        case 'accept':
        case 'reject':
          if(seller&&offer.kind==='request'&&offer.status==='pending'){
            if(!role.seller)throw new MarketError('marketSellerRequired');
            status=action.kind==='accept'?'accepted':'rejected';
          }
          break;
        case 'join':
          if(!seller&&offer.kind==='share'&&offer.status==='open'&&role.published&&role.ownerEligible){
            if(!role.member)throw new MarketError('marketMemberRequired');
            await db.query(`insert into character_market_access(offer_id,user_id)
              select $1,$2 where not exists(select 1 from character_market_access where offer_id=$1 and user_id=$2)`,[offer.id,user]);
            changedAccess=true;
            status='open';
          }
          break;
        case 'buy':
          if(!seller&&role.published&&(offer.kind==='sale'&&offer.status==='open'||offer.kind==='request'&&offer.status==='accepted'&&buyer)){
            if(!role.member)throw new MarketError('marketMemberRequired');
            if(!role.ownerEligible)throw new MarketError('marketSellerRequired');
            settlement=await settleTrade(db,offer,user,requestId);
            changedAccess=true;
            status='sold';
          }
          break;
      }
      if(!status)throw new MarketError('marketUnavailable');
      if(status!==offer.status && status!=='sold'){
        await db.query('update character_market_offers set status=$2,updated_at=now() where id=$1',[offer.id,status]);
      }
    }
    const notifyUsers=new Set([user,role.owner,...(settlement?.expiredBuyers??[])]);
    if(offer?.buyer_id)notifyUsers.add(offer.buyer_id);
    const result:Receipt={offerId,characterId,notifyUsers:[...notifyUsers],changedAccess};
    await db.query(`insert into user_asset_operations(user_id,request_id,kind,input,result) values($1,$2,'market-action',$3,$4)`,
      [user,requestId,action,{...result,trade:settlement?.trade}]);
    await db.query('commit');
    return result;
  }catch(error){
    await db.query('rollback').catch(()=>undefined);
    throw error;
  }finally{db.release();}
}
