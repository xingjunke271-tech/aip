// 已落库的回复（包括尚未显示的气泡）视为已处理，不能作为自动恢复输入。
export const chatUnansweredFailureSql = `t.kind='client-chat' and t.status='failed' and not exists (
  select 1 from chat_messages p where p.conversation_id=m.conversation_id and p.role='assistant'
    and (p.task_id=t.id or p.reply_round_id=m.reply_round_id)
)`;

// 按会话 ID 检查是否已有排队或执行中的任务。
export const activeClientChatForConversationSql = `exists (
  select 1 from chat_messages m
  join ai_tasks p on p.id=m.task_id and p.kind='client-chat' and p.status in ('queued','running')
  where m.conversation_id=v.id and m.role='user' and m.part=0
)`;

// 手动拍照记录直接已读，普通消息按轮次或任务状态判断。
export const chatMessageReadSql = "(m.role='user' and (m.type='photo-action' or r.read_at is not null or coalesce(t.status='completed',false) or (r.id is null and t.started_at is not null)))";
