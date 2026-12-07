export const CHAT_READ_CHANNEL = 'aip:chat:read';

// 读取用户确认过的最后一条角色回复，保留数据库的时间精度。
export const chatReadThroughSql = `case when v.read_through_id is not null and v.read_through_at is not null
  then jsonb_build_object('at',v.read_through_at,'id',v.read_through_id) end`;

// 会话列表和导航统一使用可见时间及已读游标判断未读。
const unreadChatMessageSql = `unread.conversation_id=v.id and unread.role='assistant'
  and (unread.visible_at,unread.id)>(coalesce(v.read_through_at,'-infinity'::timestamptz),
    coalesce(v.read_through_id,'00000000-0000-0000-0000-000000000000'::uuid))
  and unread.visible_at<=statement_timestamp()`;

/** 统计当前会话中已可见的未读回复。 */
export const chatUnreadCount = `(select count(*)::int from chat_messages unread where ${unreadChatMessageSql})`;

// 下一条尚不可见的角色消息在到达交付时间后才计入未读。
export const nextChatDeliverySql = `(select m.visible_at from chat_messages m
  where m.conversation_id=v.id and m.role='assistant' and m.visible_at>statement_timestamp()
  order by m.visible_at,m.id limit 1)`;
