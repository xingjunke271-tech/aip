import { characterInteractionSql } from '../../market/market-access.js';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { defaultLimits } from '../text/ai-service.js';
import { settleDeliveredChatScores } from '../../chat/relationship/chat-affinity.js';
import { memberPrioritySql } from '../../commerce/commerce-account.js';
import { pendingAITaskDeadlineSql } from './task-capacity.js';
import { OpenAIError } from '../providers/openai.js';

export type TaskScope = 'chat' | 'image' | 'image-edit' | 'video' | 'speech';
export type ClaimedTask = { id:string; admin_user_id:string; kind:string; input:unknown; result?:unknown; started_at?:Date; resuming?:boolean; deadline_at:Date; lease_token:string; chat_round_id?:string|null };
const mediaLease = "interval '90 seconds'";
const chatLease = "interval '20 seconds'";
export const chatRecoveryDelay = "interval '15 seconds'";

const clientConversationId = `case when pg_input_is_valid(t.input->>'conversationId','uuid')
  then (t.input->>'conversationId')::uuid end`;
const clientConversationAvailable = `exists (
  select 1 from chat_conversations v
  join users u on u.id=v.user_id and u.status='active'
  join characters c on c.id=v.character_id and c.status='published' and c.published_data is not null
    and ${characterInteractionSql('v.user_id')}
  where v.id=(${clientConversationId})
)`;

// 在数据库事务内选择下一条任务，并原子保留跨 Worker 共享的执行名额。
export async function claimAITask(pool:pg.Pool,scope:TaskScope,clientChatReady=true):Promise<ClaimedTask|undefined> {
  const db=await pool.connect();
  try {
    await db.query('begin');
    await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['ai-execution:'+scope]);
    await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['ai-admission:'+scope]);
    if (scope === 'chat') {
      await db.query(`
        update ai_tasks t set queue_priority=10
        from chat_conversations v join users u on u.id=v.user_id
        where t.queue_scope='chat' and t.kind='client-chat' and t.status='queued' and t.queue_priority<10
          and v.id=(${clientConversationId}) and not coalesce(${memberPrioritySql},false)
      `);
    }
    const settings=(await db.query('select limits from ai_settings where id=$1 for share',[scope])).rows[0];
    const limits=settings?.limits??{...defaultLimits,extraConcurrency:scope!=='chat'?5:0};
    // 已取消但处理器尚未退出的租约仍占名额，避免取消瞬间超发。
    const count=(await db.query(`
      select count(*)::int as total,count(*) filter(where queue_priority>=10)::int as ordinary from (
        select queue_priority from ai_tasks where queue_scope=$1 and lease_until>now()
        union all select 10 from chat_openings where $1='chat' and status='running' and lease_until>now()
      ) running
    `,[scope])).rows[0];
    let row:ClaimedTask|undefined;
    if(count.total<limits.concurrency+limits.extraConcurrency){
      const candidate=(await db.query(`select t.id,t.status from ai_tasks t where t.queue_scope=$1 and (
        t.status='queued' or ($1<>'chat' and t.status='running' and (t.lease_until is null or t.lease_until<=now())
          and jsonb_typeof(t.result->'supplierUuid')='string' and t.result->>'supplierUuid'<>'')
        )
        and ${pendingAITaskDeadlineSql}
        and (t.kind<>'client-chat' or $3::boolean and ${clientConversationAvailable})
        and (t.chat_round_id is null or exists(select 1 from chat_reply_rounds r where r.id=t.chat_round_id and r.active_task_id=t.id and r.status='queued'))
        and (t.queue_priority<10 or $2) and (t.kind<>'client-chat' or not exists (
          select 1 from chat_messages m
          join ai_tasks p on p.id=m.task_id and p.kind='client-chat'
          where m.conversation_id=(${clientConversationId}) and m.role='user' and m.part=0
            and p.id<>t.id and (p.status='running'
              or p.status='completed' and exists(select 1 from chat_messages pending where pending.task_id=p.id and pending.visible_at>now())
              or p.status='queued' and (p.queue_priority,p.created_at,p.id)<(t.queue_priority,t.created_at,t.id))
        )) order by t.queue_priority,t.status='queued',t.created_at,t.id for update of t skip locked limit 1`,[scope,count.ordinary<limits.concurrency,clientChatReady])).rows[0];
      if(candidate)row=(await db.query(`update ai_tasks set status='running',started_at=case when status='running' then started_at else now() end,wake_pending=false,lease_token=$2,
        deadline_at=coalesce(deadline_at,now()+interval '2 minutes'),
        lease_until=case when kind='client-chat' then least(coalesce(deadline_at,now()+interval '2 minutes'),statement_timestamp()+${chatLease})
          when queue_scope='chat' then coalesce(deadline_at,now()+interval '2 minutes')+interval '30 seconds'
          else least(deadline_at,now()+${mediaLease}) end
        where id=$1 and status=$3 returning *, $3::text='running' as resuming`,[candidate.id,randomUUID(),candidate.status])).rows[0];
      if (row?.kind === 'client-chat') {
        if (row.chat_round_id) {
          await db.query("update chat_reply_rounds set status='generating',updated_at=now() where id=$1 and active_task_id=$2", [row.chat_round_id,row.id]);
        } else {
          const { rows } = await db.query<{ id: string }>(`
            insert into chat_reply_rounds (id,conversation_id,through_turn,language,status,active_task_id)
            select gen_random_uuid(),m.conversation_id,m.turn,t.input->>'language','generating',t.id
            from ai_tasks t join chat_messages m on m.task_id=t.id and m.role='user' and m.part=0 and m.turn=(t.input->>'turn')::int
            where t.id=$1 returning id
          `, [row.id]);
          if (rows[0]) {
            row.chat_round_id = rows[0].id;
            await db.query('update ai_tasks set chat_round_id=$2 where id=$1', [row.id,row.chat_round_id]);
            await db.query("update chat_messages set reply_round_id=$2 where task_id=$1 and role='user' and part=0", [row.id,row.chat_round_id]);
          }
        }
      }
    }
    await db.query('commit');return row;
  }catch(error){await db.query('rollback');throw error;}finally{db.release();}
}

// 仅释放本次领取对应的租约，过期处理器不能释放其他执行的名额。
export async function releaseAITask(pool:pg.Pool,task:ClaimedTask) {
  await pool.query('update ai_tasks set lease_token=null,lease_until=null where id=$1 and lease_token=$2',[task.id,task.lease_token]);
}

/** 为持有执行凭证的聊天和媒体任务续租，租约不超过任务执行截止时间。 */
export async function renewAITaskLease(pool:pg.Pool,task:ClaimedTask) {
  const lease = task.kind === 'client-chat' ? chatLease : mediaLease;
  const renewed=await pool.query(`update ai_tasks set lease_until=least(deadline_at,clock_timestamp()+${lease})
    where id=$1 and lease_token=$2 and status='running' and (kind='client-chat' or queue_scope<>'chat')
      and deadline_at>clock_timestamp() and lease_until>clock_timestamp()`,[task.id,task.lease_token]);
  return renewed.rowCount===1;
}

/** 仅在执行凭证有效期间更新任务输入。 */
export async function updateOwnedAITaskInput(db: pg.PoolClient, owner: { id:string; lease:string }, input: Record<string, unknown>) {
  const changed = await db.query(`
    update ai_tasks set input=input || $3::jsonb
    where id=$1 and lease_token=$2 and status='running'
      and deadline_at>clock_timestamp() and lease_until>clock_timestamp()
  `, [owner.id,owner.lease,JSON.stringify(input)]);
  return changed.rowCount === 1;
}

/** 在调用供应商前记录实际选中的模型，只允许当前执行者写入。 */
export async function recordRunningAITaskModel(db: Pick<pg.Pool,'query'>, task: ClaimedTask, model: string) {
  const changed = await db.query(`
    update ai_tasks set result=coalesce(result,'{}'::jsonb) || jsonb_build_object('model',$3::text)
    where id=$1 and lease_token=$2 and status='running'
      and deadline_at>clock_timestamp() and lease_until>clock_timestamp()
  `, [task.id,task.lease_token,model]);
  if (changed.rowCount !== 1) throw new OpenAIError('AI_CANCELLED',409,'任务已结束或执行凭证失效');
}

/** 在结果事务内确认执行凭证，返回模型任务的完成时间。 */
export async function completeOwnedAITask(db: Pick<pg.PoolClient,'query'>, task: ClaimedTask, result: unknown) {
  const { rows: [row] } = await db.query<{ finished_at:string }>(`
    update ai_tasks set status='completed',result=$3,finished_at=clock_timestamp()
    where id=$1 and lease_token=$2 and status='running'
      and deadline_at>clock_timestamp() and lease_until>clock_timestamp()
    returning to_json(finished_at) as finished_at
  `, [task.id,task.lease_token,JSON.stringify(result)]);
  return row?.finished_at;
}

/** 仅由当前执行者写入一次最终失败结果。 */
export async function failOwnedAITask(db: Pick<pg.PoolClient,'query'>, task: ClaimedTask, failure: { code:string; message:string; result?:unknown }) {
  const changed = await db.query(`
    update ai_tasks set status='failed',error_code=$3,error_message=$4,result=coalesce($5::jsonb,result),
      finished_at=clock_timestamp(),wake_pending=false
    where id=$1 and lease_token=$2 and status='running'
  `, [task.id,task.lease_token,failure.code,failure.message,failure.result === undefined ? null : JSON.stringify(failure.result)]);
  return changed.rowCount === 1;
}

// 清理到期任务并读取下次截止时间，用单次定时器处理超时和崩溃恢复。
export async function nextTaskDeadline(pool:pg.Pool,scope:TaskScope,includeLeasesSince?: Date) {
  const lostChatLease = "kind='client-chat' and status='running' and (lease_until is null or lease_until<deadline_at)";
  const expired=(await pool.query<{id:string;kind:string;error_code:string}>(`
    update ai_tasks set status='failed',
      error_code=case when ${lostChatLease} then 'AI_WORKER_INTERRUPTED' else 'AI_TASK_TIMEOUT' end,
      error_message=case when ${lostChatLease} then 'Worker 中断，聊天执行租约已失效' else 'AI 任务超时或执行中断' end,
      finished_at=now(),wake_pending=false,
      lease_token=case when kind='client-chat' then null else lease_token end,
      lease_until=case when kind='client-chat' then null else lease_until end
    where queue_scope=$1 and status in ('queued','running') and (
      deadline_at<=now() or kind='client-chat' and status='running' and (lease_until is null or lease_until<=now())
    ) returning id,kind,error_code
  `,[scope])).rows;
  const unavailable = scope==='chat' ? (await pool.query<{id:string;kind:string}>(`
    update ai_tasks t set status='failed',error_code='CHAT_INTERACTION_UNAVAILABLE',error_message='会话已不可互动',
      finished_at=now(),wake_pending=false
    where t.kind='client-chat' and t.queue_scope='chat' and t.status='queued' and not ${clientConversationAvailable}
    returning t.id,t.kind
  `)).rows : [];
  if (scope === 'chat') await pool.query(`
    update chat_reply_rounds r set
      status=case when t.status='completed' then 'completed' else 'failed' end,
      active_task_id=null,close_reason=t.error_code,updated_at=now(),
      closed_at=case when t.status='completed' then (
        select max(m.visible_at) from chat_messages m where m.task_id=t.id and m.role='assistant'
      ) else t.finished_at end
    from ai_tasks t where r.active_task_id is not null and t.id=r.active_task_id and (
      r.status in ('queued','generating') and t.status='failed'
      or r.status='delivering' and t.status='completed' and not exists (
        select 1 from chat_messages m where m.task_id=t.id and m.role='assistant' and m.visible_at>now()
      )
    )
  `);
  const scored = scope === 'chat' ? await settleDeliveredChatScores(pool) : [];
  const row=(await pool.query<{at:Date|null;recovery_at:Date|null}>(`
    with recovery as (
      select min(finished_at+${chatRecoveryDelay}) as at from ai_tasks
      where $1='chat' and queue_scope='chat' and kind='client-chat' and status='failed'
        and error_code in ('AI_WORKER_RESTART','AI_WORKER_INTERRUPTED')
        and finished_at>coalesce($2::timestamptz,now())-${chatRecoveryDelay}
    )
    select min(at) as at,(select at from recovery) as recovery_at from (
    select deadline_at as at from ai_tasks where queue_scope=$1 and status in ('queued','running')
    union all select lease_until as at from ai_tasks where queue_scope=$1 and lease_until>coalesce($2::timestamptz,now())
    union all select at from recovery
    union all select lease_until as at from chat_openings where $1='chat' and status='running' and lease_until>now()
    union all select m.visible_at as at from ai_tasks t join chat_messages m on m.conversation_id=(${clientConversationId})
      where $1='chat' and t.queue_scope='chat' and t.kind='client-chat' and t.status='queued'
        and m.role='assistant' and m.visible_at>coalesce($2::timestamptz,now())
    union all select m.visible_at as at from chat_reply_rounds r join chat_messages m on m.task_id=r.active_task_id
      where $1='chat' and r.status='delivering' and m.role='assistant' and m.visible_at>coalesce($2::timestamptz,now())
    union all select m.visible_at as at from chat_conversations v join chat_messages m on m.conversation_id=v.id
      where $1='chat' and v.pending_since is not null and m.role='assistant' and m.visible_at>coalesce($2::timestamptz,now())
  ) deadlines`,[scope,includeLeasesSince??null])).rows[0];
  return {expired,unavailable,scored,next:scored.length===50?Date.now():row?.at?.getTime(),recoveryAt:row?.recovery_at?.getTime()};
}
