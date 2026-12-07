import type pg from 'pg';
import { randomUUID } from 'node:crypto';
import type { ClientAssetOperation, ClientAssets, ClientAssetResult, ClientLocale } from '@aip/contracts';
import { affinityMaximum, giftDailyLimit, readAffinitySettlement, writeAffinity } from '../relationship/chat-affinity.js';
import { heartTicketId as ticketId } from './asset-catalog-rules.js';
import { appendUserChatMessage } from '../conversation/chat-messages.js';
import { activeChatConversationSql } from '../conversation/chat-conversation.js';
import { addPermanentChatAllowance, lockCommerceAccount } from '../../commerce/commerce-account.js';

type Balance = { gifted: number; paid: number; withdrawable: number; tickets: number };
type CatalogEntry = { id:string; kind:'gift'|'ticket'; name:string; icon:string; price:number; growth:number };
type AssetErrorCode = 'balanceLow' | 'stockChanged' | 'giftLocked' | 'giftLimit' | 'giftDailyLimit' | 'giftUnavailable' | 'priceChanged' | 'requestConflict';

export class AssetError extends Error {
  // 保存安全的业务错误码，交由客户端路由本地化。
  constructor(public readonly code: AssetErrorCode) { super(code); }
}

// 读取同账号的可用余额，历史账号没有余额记录时从零开始。
async function readBalance(db: Pick<pg.Pool,'query'>, user: string): Promise<Balance> {
  return (await db.query<Balance>('select gifted,paid,withdrawable,tickets from user_asset_balances where user_id=$1',[user])).rows[0]
    ?? {gifted:0,paid:0,withdrawable:0,tickets:0};
}

/** 读取实时余额，避开礼物目录与背包查询。 */
export async function readClientBalances(db: Pick<pg.Pool,'query'>, user: string) {
  const balance=await readBalance(db,user);
  return {stars:balance.gifted+balance.paid+balance.withdrawable,...balance};
}

// 购买时持有商品共享锁，确认当前价格及启用状态。
async function readCatalogItem(db: pg.PoolClient, id: string, kind: CatalogEntry['kind']) {
  const {rows}=await db.query<CatalogEntry>(`
    select id,kind,name,icon,price,growth from asset_catalog where id=$1 and kind=$2 and enabled
      and price>0 for share
  `,[id,kind]);
  if (rows.length!==1) throw new AssetError('giftUnavailable');
  return rows[0]!;
}

/** 读取本人星币余额、心动券与礼物库存。 */
export async function readClientAssets(db: Pick<pg.Pool,'query'>, user: string): Promise<ClientAssets> {
  const balance = await readClientBalances(db,user);
  const { rows } = await db.query<{gift_id:string;quantity:number}>('select gift_id,quantity from user_gift_inventory where user_id=$1',[user]);
  const catalog=(await db.query<CatalogEntry>('select id,kind,name,icon,price,growth from asset_catalog where enabled and price>0 order by sort_order,id')).rows;
  const stock = new Map(rows.map(row=>[row.gift_id,row.quantity]));
  return { ...balance,
    gifts:catalog.filter(gift=>gift.kind==='gift').map(({id,name,icon,price,growth})=>({id,name,icon,price,growth,quantity:stock.get(id)??0})),
    ticketPrice:catalog.find(item=>item.id===ticketId&&item.kind==='ticket')?.price??null };
}

/** 在用户注册事务内发放礼包中的咖啡与心动券。 */
export async function grantStarterAssets(db: pg.PoolClient, user: string) {
  await db.query('insert into user_asset_balances (user_id,gifted,paid,withdrawable,tickets) values ($1,0,0,0,10)',[user]);
  await db.query("insert into user_gift_inventory (user_id,gift_id,quantity) values ($1,'coffee',1)",[user]);
}

/** 原子完成资产操作，送礼每日每角色最多成功两次，同时保存消息、账本和幂等回执。 */
export async function performAssetOperation(pool: pg.Pool,user: string,requestId: string,input: ClientAssetOperation,language: ClientLocale,privateMode?:boolean): Promise<ClientAssetResult> {
  const db = await pool.connect();
  try {
    await db.query('begin');
    await lockCommerceAccount(db,user);
    const old = (await db.query<{ matches:boolean; result:ClientAssetResult }>(
      'select input=$3::jsonb as matches,result from user_asset_operations where user_id=$1 and request_id=$2',
      [user,requestId,JSON.stringify(input)])).rows[0];
    if (old) {
      if (!old.matches) throw new AssetError('requestConflict');
      await db.query('commit');
      if (!old.result.message) return old.result;
      const {id,role,type,text,visibleAt,read}=old.result.message;
      return {...old.result,message:{id,role,type,text,visibleAt,...(read?{read}: {})}};
    }
    const userRow = (await db.query("select id from users where id=$1 and status='active'",[user])).rows[0];
    if (!userRow) throw new AssetError('giftUnavailable');
    const balance = await readBalance(db,user);
    const original = {...balance};
    let affinity:ClientAssetResult['affinity'];
    let message:ClientAssetResult['message'];
    let cost = 0;
    if (input.kind === 'buy-chat') {
      cost=input.stars;
      if (balance.gifted+balance.paid+balance.withdrawable<cost) throw new AssetError('balanceLow');
      await addPermanentChatAllowance(db,user,cost*2);
    } else if (input.kind === 'buy-ticket') {
      const ticket = await readCatalogItem(db,ticketId,'ticket');
      if (input.price !== ticket.price) throw new AssetError('priceChanged');
      cost = ticket.price * input.quantity;
      balance.tickets += input.quantity;
    } else {
      const gift = await readCatalogItem(db,input.giftId,'gift');
      if (input.kind!=='send' && input.price!==gift.price) throw new AssetError('priceChanged');
      const stock = (await db.query<{quantity:number}>('select quantity from user_gift_inventory where user_id=$1 and gift_id=$2',[user,gift.id])).rows[0]?.quantity ?? 0;
      if (input.kind==='buy') {
        cost=gift.price*input.quantity;
        const updated=await db.query('update user_gift_inventory set quantity=quantity+$3 where user_id=$1 and gift_id=$2',[user,gift.id,input.quantity]);
        if (!updated.rowCount) await db.query('insert into user_gift_inventory (user_id,gift_id,quantity) values ($1,$2,$3)',[user,gift.id,input.quantity]);
      } else {
        await db.query("select pg_advisory_xact_lock(hashtextextended('ai-admission:chat',0))");
        const character=(await db.query<{private_owner_id:string|null;name:string}>(
          "select private_owner_id,coalesce(published_data->>'name',name) as name from characters where id=$1 and status='published' and published_data is not null",[input.characterId])).rows[0];
        if (!character || (character.private_owner_id && character.private_owner_id!==user)) throw new AssetError('giftUnavailable');
        if (character.private_owner_id) throw new AssetError('giftLimit');
        if ((input.kind==='send' && stock<1) || (input.kind==='buy-send' && stock>0)) throw new AssetError('stockChanged');
        const previous = await readAffinitySettlement(db,user,input.characterId);
        if (previous.highest<1000) throw new AssetError('giftLocked');
        const { rows: [daily] } = await db.query<{ count: number }>(`
          select count(*)::int as count from character_affinity_events
          where user_id=$1 and character_id=$2 and day=$3 and source='gift'
        `, [user,input.characterId,previous.day]);
        if (daily!.count>=giftDailyLimit) throw new AssetError('giftDailyLimit');
        const gain=Math.min(gift.growth*100,Math.max(0,affinityMaximum-previous.value));
        if (input.kind==='buy-send') {
          cost=gift.price;
          if (balance.gifted+balance.paid+balance.withdrawable<cost) throw new AssetError('balanceLow');
        } else {
          const used=await db.query('update user_gift_inventory set quantity=quantity-1 where user_id=$1 and gift_id=$2 and quantity>0',[user,gift.id]);
          if (used.rowCount!==1) throw new AssetError('stockChanged');
        }
        affinity=await writeAffinity(db,{user,character:input.characterId,source:'gift',sourceId:requestId,previous,units:gain});
        const conversation = (await db.query<{id:string;is_private:boolean|null}>(
          `select v.id,v.is_private from chat_conversations v where user_id=$1 and character_id=$2 and ${activeChatConversationSql}`,[user,input.characterId])).rows[0];
        if(privateMode!==undefined && privateMode!==(conversation?.is_private===true))throw new AssetError('requestConflict');
        message=await appendUserChatMessage(db,{
          id:randomUUID(),conversationId:conversation?.id??randomUUID(),userId:user,characterId:input.characterId,
          characterName:character.name,createConversation:!conversation,type:'gift',text:`[${gift.name}] ×1`,language,
        });
      }
    }
    if (balance.gifted+balance.paid+balance.withdrawable<cost) throw new AssetError('balanceLow');
    const giftedUsed=Math.min(cost,balance.gifted);
    const paidUsed=Math.min(cost-giftedUsed,balance.paid);
    balance.gifted-=giftedUsed;
    balance.paid-=paidUsed;
    balance.withdrawable-=cost-giftedUsed-paidUsed;
    if (Object.keys(balance).some(key=>balance[key as keyof Balance]!==original[key as keyof Balance])) {
      const values=[user,balance.gifted,balance.paid,balance.withdrawable,balance.tickets];
      const updated=await db.query('update user_asset_balances set gifted=$2,paid=$3,withdrawable=$4,tickets=$5 where user_id=$1',values);
      if (!updated.rowCount) await db.query('insert into user_asset_balances (user_id,gifted,paid,withdrawable,tickets) values ($1,$2,$3,$4,$5)',values);
    }
    const result={assets:await readClientAssets(db,user),...(affinity?{affinity}:{}),...(message?{message}:{}),paidStars:cost,
      sources:{gifted:balance.gifted-original.gifted,paid:balance.paid-original.paid,withdrawable:balance.withdrawable-original.withdrawable}};
    await db.query('insert into user_asset_operations (user_id,request_id,kind,input,result) values ($1,$2,$3,$4,$5)',[user,requestId,input.kind,JSON.stringify(input),JSON.stringify(result)]);
    await db.query('commit');
    return result;
  } catch (error) { await db.query('rollback'); throw error; }
  finally {db.release();}
}
