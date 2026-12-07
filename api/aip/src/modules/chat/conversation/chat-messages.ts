import type pg from 'pg';
import type { ClientChatMessage, ClientLocale } from '@aip/contracts';

// 在会话写入事务内保存用户消息，分配轮次并标记待处理。
export async function appendUserChatMessage(db: pg.PoolClient, input: {
  id: string; conversationId: string; userId: string; characterId: string; characterName: string;
  createConversation: boolean; text: string; type: 'text' | 'audio' | 'gift'; language: ClientLocale;
}): Promise<ClientChatMessage> {
  const { id, conversationId, userId, characterId, characterName, text, type, language } = input;
  if (input.createConversation) {
    await db.query('insert into chat_conversations (id,user_id,character_id,character_name) values ($1,$2,$3,$4)',
      [conversationId,userId,characterId,characterName]);
  }
  const last = (await db.query<{ turn: number }>(
    'select turn from chat_messages where conversation_id=$1 and part=0 order by turn desc limit 1',[conversationId])).rows[0];
  const turn = (last?.turn ?? 0) + 1;
  const { rows: [inserted] } = await db.query<{ visibleAt: string }>(`
    insert into chat_messages (id,conversation_id,turn,part,role,text,type,visible_at,reply_language)
    values ($1,$2,$3,0,'user',$4,$5,clock_timestamp(),$6) returning to_json(visible_at) as "visibleAt"
  `,[id,conversationId,turn,text,type,language]);
  await db.query(`update chat_conversations set pending_since=coalesce(pending_since,now()),updated_at=now(),
    started_at=case when $2 in ('text','audio') then coalesce(started_at,now()) else started_at end where id=$1`,[conversationId,type]);
  return { id, role: 'user', type, text, visibleAt: inserted!.visibleAt };
}
