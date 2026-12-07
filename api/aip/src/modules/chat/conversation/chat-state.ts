import type { ClientChatState } from '@aip/contracts';
import chatLimits from '@aip/contracts/chat-limits.json' with { type: 'json' };
import type pg from 'pg';
import { chatMessageReadSql, chatUnansweredFailureSql } from './chat-rounds.js';

// 每轮回复覆盖该轮合并的输入。只计算最新一轮可见回复之后的文字消息，最多数到发送上限。
export const chatPendingReplyCountSql = `(select count(*)::int from (
  select 1 from chat_messages m
  where m.conversation_id=v.id and m.role='user' and m.part=0 and coalesce(m.type,'text') in ('text','audio')
    and m.turn>coalesce((
      select p.turn from chat_messages p
      where p.conversation_id=v.id and p.role='assistant' and p.task_id is not null
        and p.visible_at<=statement_timestamp()
      order by p.turn desc limit 1
    ),0)
  limit ${chatLimits.pendingReplyLimit}
) pending_inputs)`;

// 按会话只查最新输入和仍在处理或交付的轮次，复用现有轮次与任务索引。
export const chatStateJoins = `
  left join lateral (
    select m.id,m.task_id,m.reply_round_id from chat_messages m
    where m.conversation_id=v.id and m.role='user' and m.part=0 and m.type is distinct from 'photo-action'
    order by m.turn desc limit 1
  ) latest on true
  left join lateral (
    select t.id,t.status,t.deadline_at,delivery.next_at
    from (
      select r.active_task_id as task_id from chat_reply_rounds r
      where r.conversation_id=v.id and r.status in ('queued','generating','delivering')
      union all
      select latest.task_id where latest.reply_round_id is null and latest.task_id is not null
    ) current_tasks
    join ai_tasks t on t.id=current_tasks.task_id
    left join lateral (
      select min(m.visible_at) as next_at from chat_messages m
      where t.status='completed' and m.task_id=t.id and m.conversation_id=v.id
        and m.role='assistant' and m.visible_at>statement_timestamp()
    ) delivery on true
    where t.status in ('queued','running') and (t.deadline_at is null or t.deadline_at>statement_timestamp())
      or delivery.next_at is not null
    order by (t.status='queued'),t.created_at,t.id limit 1
  ) active on true
`;

export const chatStateColumns = `
  (v.pending_since is not null or active.id is not null or exists (
    select 1 from chat_messages m join ai_tasks t on t.id=m.task_id
    where m.conversation_id=v.id and m.id=latest.id and ${chatUnansweredFailureSql}
  )) as awaiting,
  ${chatPendingReplyCountSql} as pending_reply_count,
  coalesce(active.status='running',false) as typing,
  coalesce(v.is_private,false) as private_mode,
  active.id as active_task_id,
  latest.task_id as latest_task_id,
  case when active.status in ('queued','running') then active.deadline_at else active.next_at end as next_at,
  statement_timestamp() as checked_at
`;

// 转为客户端实际使用的会话状态，不暴露任务或模型字段。
export function chatStateView(row?:{typing:boolean;awaiting:boolean;pending_reply_count:number;private_mode:boolean}):ClientChatState {
  return {typing:row?.typing??false,awaiting:row?.awaiting??false,pendingReplyCount:row?.pending_reply_count??0,privateMode:row?.private_mode??false};
}

// 只读取触发本次变更的任务输入，避免扫描最近聊天记录。
export async function readChatTaskReceipts(db:Pick<pg.Pool,'query'>,conversationId:string,taskIds:readonly string[]) {
  if (!taskIds.length) return [];
  const {rows}=await db.query<{id:string}>(`
    select m.id from chat_messages m
    join ai_tasks t on t.id=m.task_id
    left join chat_reply_rounds r on r.id=m.reply_round_id and r.conversation_id=m.conversation_id
    where m.task_id=any($2::uuid[]) and m.conversation_id=$1 and m.role='user' and m.part=0 and ${chatMessageReadSql}
  `,[conversationId,taskIds]);
  return rows.map(row=>row.id);
}
