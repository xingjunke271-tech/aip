import { lockChatConversation } from '../conversation/chat-conversation.js';
import { characterInteractionSql } from '../../market/market-access.js';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { ClientLocale } from '@aip/contracts';
import { readAIWaitingCapacity } from '../../ai/tasks/task-capacity.js';
import { chatRecoveryDelay, updateOwnedAITaskInput } from '../../ai/tasks/task-concurrency.js';
import { activeClientChatForConversationSql, chatUnansweredFailureSql } from '../conversation/chat-rounds.js';
import { chatAllowanceJoin, hasChatAllowance, memberPrioritySql } from '../../commerce/commerce-account.js';

type BatchInput = { id: string; turn: number; reply_language: ClientLocale; text_bytes: number };
const pendingInput = 'm.task_id is null and m.reply_round_id is null and m.reply_language is not null';
const recoveryAt = `coalesce(t.finished_at,t.created_at,'-infinity'::timestamptz)+case
  when t.error_code in ('AI_QUOTA_EXHAUSTED','AI_NOT_CONFIGURED','AI_AUTH_FAILED','AI_SECRET_UNAVAILABLE',
    'AI_SELECTED_MODEL_NOT_FOUND','AI_SELECTED_MODEL_DISABLED','AI_SELECTED_MODEL_UNAVAILABLE')
  then interval '2 minutes' else ${chatRecoveryDelay} end`;
const failedConversations = `
  left join (
    select m.conversation_id,max(t.finished_at) as last_failed_at
    from ai_tasks t join chat_messages m on m.task_id=t.id
    where t.queue_scope='chat' and m.role='user' and m.part=0 and ${chatUnansweredFailureSql}
    group by m.conversation_id
    having max(${recoveryAt})<=statement_timestamp()
  ) failed on failed.conversation_id=v.id
`;

// 先保留已进队的输入，再在同一预算内合并新消息。
async function readBatch(db: pg.PoolClient, conversationId: string, taskId: string | null, includeFailed: boolean) {
  const { rows } = await db.query<BatchInput>(`
    select m.id,m.turn,coalesce(m.reply_language,t.input->>'language','zh-CN') as reply_language,
      octet_length(m.text) as text_bytes
    from chat_messages m left join ai_tasks t on t.id=m.task_id
    where m.conversation_id=$1 and m.role='user' and m.part=0
      and (m.task_id=$2 or (${pendingInput}) or ($3::boolean and ${chatUnansweredFailureSql}))
    order by coalesce(m.task_id=$2,false) desc,m.turn limit 16
  `, [conversationId,taskId,includeFailed]);
  const batch: BatchInput[] = [];
  let remaining = 12000;
  for (const message of rows) {
    if (batch.length && message.text_bytes > remaining) break;
    batch.push(message);
    remaining -= message.text_bytes;
  }
  return batch.sort((first, second) => first.turn-second.turn);
}

// 在会话行锁内绑定已读轮次，并重新计算尚未入队的最早消息。
async function bindInputs(db: pg.PoolClient, conversationId: string, taskId: string, roundId: string, batch: BatchInput[]) {
  const bound = await db.query(`
    update chat_messages set task_id=$2,reply_round_id=$3
    where conversation_id=$1 and id=any($4::uuid[]) and role='user' and part=0
  `, [conversationId,taskId,roundId,batch.map(message=>message.id)]);
  if (bound.rowCount !== batch.length) throw new Error('CHAT_PENDING_BATCH_CHANGED');
  await db.query(`
    update chat_conversations set pending_since=(
      select min(m.created_at) from chat_messages m where m.conversation_id=$1 and m.role='user' and m.part=0 and ${pendingInput}
    ) where id=$1
  `, [conversationId]);
}

/** 上轮气泡发完后接纳待回复消息，补扫时一并恢复没有保存回复的失败任务。 */
export async function enqueueClientChats(pool: pg.Pool, options: { retryFailed?: boolean } = {}) {
  const db = await pool.connect();
  try {
    await db.query('begin');
    await db.query("select pg_advisory_xact_lock(hashtextextended('ai-admission:chat',0))");
    const capacity = await readAIWaitingCapacity(db,'chat');
    const admitted: { id:string }[] = [];
    if (capacity.ordinary > 0 || capacity.priority > 0) {
      const { rows } = await db.query<{ id:string; member:boolean }>(`
        select v.id,access.member from chat_conversations v
        join users u on u.id=v.user_id and u.status='active'
        join characters c on c.id=v.character_id and c.status='published' and c.published_data is not null
          and ${characterInteractionSql('v.user_id')}
        cross join lateral (select coalesce(${memberPrioritySql},false) as member) access
        ${chatAllowanceJoin}
        ${options.retryFailed ? failedConversations : ''}
        where (v.pending_since is not null ${options.retryFailed ? 'or failed.conversation_id is not null' : ''})
          and not ${activeClientChatForConversationSql}
          and not exists (
            select 1 from chat_messages m
            where m.conversation_id=v.id and m.role='assistant'
              and m.visible_at>statement_timestamp()
          )
          and not exists (
            select 1 from chat_messages m join ai_tasks t on t.id=m.task_id
            where m.conversation_id=v.id and m.role='user' and m.part=0
              and ${chatUnansweredFailureSql} and (${recoveryAt})>statement_timestamp()
          )
          and ${hasChatAllowance} and (case when access.member then $2::int>0 else $3::int>0 end)
        order by access.member desc,${options.retryFailed ? 'coalesce(v.pending_since,failed.last_failed_at,v.updated_at)' : 'v.pending_since'},v.id
        limit $1 for update of v skip locked
      `, [Math.min(capacity.priority,50),capacity.priority,capacity.ordinary]);
      for (const conversation of rows) {
        const lane = conversation.member ? 'priority' : 'ordinary';
        if (!capacity[lane]) continue;
        const batch = await readBatch(db,conversation.id,null,true);
        const last = batch.at(-1);
        if (!last) {
          await db.query('update chat_conversations set pending_since=null where id=$1',[conversation.id]);
          continue;
        }
        const id = randomUUID();
        const round = randomUUID();
        await db.query(`
          insert into chat_reply_rounds(id,conversation_id,through_turn,language,status,active_task_id,read_at)
          values ($1,$2,$3,$4,'queued',$5,now())
        `, [round,conversation.id,last.turn,last.reply_language,id]);
        await db.query(`
          insert into ai_tasks(id,kind,status,input,deadline_at,queue_scope,queue_priority,chat_round_id,wake_pending)
          values ($1,'client-chat','queued',$2,null,'chat',$4,$3,true)
        `, [id,JSON.stringify({conversationId:conversation.id,turn:last.turn,language:last.reply_language}),round,lane==='priority'?5:10]);
        await bindInputs(db,conversation.id,id,round,batch);
        // 两种优先级共用等待人数，每次入队同时减少两种可用额度。
        capacity.ordinary = Math.max(0,capacity.ordinary-1);
        capacity.priority--;
        admitted.push({ id });
      }
    }
    await db.query('commit');
    return admitted;
  } catch (error) { await db.query('rollback'); throw error; } finally { db.release(); }
}

/** 在准备执行时重新读取并冻结这一轮的消息范围和语言。 */
export async function freezeClientChatInputs(pool: pg.Pool, conversationId: string, taskId: string, roundId: string, lease: string) {
  const db = await pool.connect();
  try {
    await db.query('begin');
    await lockChatConversation(db,conversationId);
    const batch = await readBatch(db,conversationId,taskId,false);
    const last = batch.at(-1);
    if (!last) throw new Error('CHAT_MESSAGE_MISSING');
    if (!await updateOwnedAITaskInput(db,{id:taskId,lease},{turn:last.turn,language:last.reply_language})) {
      throw new Error('CHAT_TASK_NO_LONGER_ACTIVE');
    }
    const updated = await db.query(`
      update chat_reply_rounds set through_turn=$3,language=$4,read_at=coalesce(read_at,now()),updated_at=now()
      where id=$1 and active_task_id=$2 and status='generating'
    `, [roundId,taskId,last.turn,last.reply_language]);
    if (updated.rowCount !== 1) throw new Error('CHAT_ROUND_CHANGED');
    await bindInputs(db,conversationId,taskId,roundId,batch);
    await db.query('commit');
    return { turn:last.turn,language:last.reply_language };
  } catch (error) { await db.query('rollback'); throw error; } finally { db.release(); }
}
