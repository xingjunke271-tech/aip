import type pg from 'pg';

// 普通会话保存当前模式，私密会话使用独立 ID 保存消息、任务和记忆。
export const activeChatConversationSql = `coalesce(v.is_private,false)=coalesce((
  select normal.private_mode from chat_conversations normal
  where normal.user_id=v.user_id and normal.character_id=v.character_id and not coalesce(normal.is_private,false)
  limit 1
),false)`;

/** 锁定已有会话，与入队扫描的会话行锁协调消息写入。 */
export async function lockChatConversation(db: pg.PoolClient, conversationId: string) {
  await db.query('select id from chat_conversations where id=$1 for update', [conversationId]);
}

/** 在账号锁内先共享锁定角色，再锁定会话，随后按新快照复核互动资格。 */
export async function lockChatWrite(db: pg.PoolClient, characterId: string, conversationId: string) {
  const start = performance.now();
  await db.query('select id from characters where id=$1 for share', [characterId]);
  await lockChatConversation(db, conversationId);
  const acquired = performance.now();
  return { acquired, waitMs: Math.round(acquired-start) };
}
