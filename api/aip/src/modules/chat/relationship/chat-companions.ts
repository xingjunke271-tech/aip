import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { lockCommerceAccount } from '../../commerce/commerce-account.js';
import { affinityMaximum, affinityView } from './chat-affinity.js';

/** 在同一事务内校验满值、扣券和确定私人伴侣归属。 */
export async function upgradePrivateCompanion(pool: pg.Pool, user: string, character: string) {
  const db = await pool.connect();
  try {
    await db.query('begin');
    await lockCommerceAccount(db,user);
    await db.query("select pg_advisory_xact_lock(hashtextextended('ai-admission:chat',0))");
    const {rows:[role]} = await db.query<{private_owner_id:string|null;published:boolean;value:number}>(`
      select c.private_owner_id,(c.status='published' and c.published_data is not null) as published,
        coalesce(a.value,0) as value
      from characters c join users u on u.id=$2 and u.status='active'
      left join character_affinities a on a.character_id=c.id and a.user_id=u.id
      where c.id=$1 for update of c for share of u
    `,[character,user]);
    const affinity=affinityView(affinityMaximum,affinityMaximum,true);
    if(role?.private_owner_id===user) {
      await db.query('commit');
      return {affinity,upgraded:false};
    }
    if(!role?.published||role.private_owner_id) {
      await db.query('rollback');
      return {error:'companionUnavailable' as const};
    }
    if(role.value<affinityMaximum) {
      await db.query('rollback');
      return {error:'companionAffinityLow' as const};
    }
    const debit=await db.query('update user_asset_balances set tickets=tickets-1 where user_id=$1 and tickets>=1',[user]);
    if(debit.rowCount!==1) {
      await db.query('rollback');
      return {error:'companionTicketsLow' as const};
    }
    const claimed=await db.query('update characters set private_owner_id=$2 where id=$1 and private_owner_id is null',[character,user]);
    if(claimed.rowCount!==1)throw new Error('COMPANION_OWNERSHIP_CHANGED');
    // 保留原聊天记录，停止接纳其他账号在该会话里的新回复任务。
    await db.query('update chat_conversations set pending_since=null where character_id=$1 and user_id<>$2 and pending_since is not null',[character,user]);
    await db.query(`update ai_tasks t set status='cancelled',error_code='CHAT_CHARACTER_PRIVATE',
      finished_at=now(),wake_pending=false from chat_conversations v
      where v.character_id=$1 and v.user_id<>$2 and t.kind='client-chat' and t.status='queued'
        and t.input->>'conversationId'=v.id::text`,[character,user]);
    await db.query(`insert into user_asset_operations(user_id,request_id,kind,input,result)
      values($1,$2,'companion-upgrade',$3,$4)`,[user,randomUUID(),JSON.stringify({characterId:character}),JSON.stringify({tickets:1,affinity})]);
    await db.query('commit');
    return {affinity,upgraded:true};
  } catch(error) {
    await db.query('rollback').catch(()=>undefined);
    throw error;
  } finally { db.release(); }
}
