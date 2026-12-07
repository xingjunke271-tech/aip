import { sql } from 'drizzle-orm';
import { boolean, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const chatConversations = pgTable('chat_conversations', {
  id: uuid('id'), userId: uuid('user_id'), characterId: uuid('character_id'), characterName: text('character_name'),
  readThroughAt: timestamp('read_through_at', { withTimezone: true }), readThroughId: uuid('read_through_id'),
  pendingSince: timestamp('pending_since', { withTimezone: true }),
  startedAt: timestamp('started_at', { withTimezone: true }),
  privateMode: boolean('private_mode').default(false),
  isPrivate: boolean('is_private').default(false),
  contextSummary: text('context_summary'),
  summaryThroughTurn: integer('summary_through_turn'),
  summaryThroughAt: timestamp('summary_through_at', { withTimezone: true }),
  summaryThroughId: uuid('summary_through_id'),
  summaryDueAt: timestamp('summary_due_at', { withTimezone: true }),
  summaryMemoryAt: timestamp('summary_memory_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, t => [
  index('chat_conversations_id_idx').on(t.id),
  index('chat_conversations_user_character_idx').on(t.userId,t.characterId),
  index('chat_conversations_user_updated_idx').on(t.userId,t.updatedAt,t.id),
  index('chat_conversations_pending_idx').on(t.pendingSince,t.id).where(sql`${t.pendingSince} is not null`),
  index('chat_conversations_summary_due_idx').on(t.summaryDueAt,t.id).where(sql`${t.summaryDueAt} is not null`),
]);

export const chatMessages = pgTable('chat_messages', {
  id: uuid('id'), conversationId: uuid('conversation_id'), taskId: uuid('task_id'), replyToMessageId: uuid('reply_to_message_id'),
  replyRoundId: uuid('reply_round_id'),
  replyLanguage: text('reply_language'),
  turn: integer('turn'), part: integer('part'), role: text('role'), type: text('type'), text: text('text'),
  visibleAt: timestamp('visible_at', { withTimezone: true }), createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
}, t => [index('chat_messages_conversation_turn_idx').on(t.conversationId,t.turn,t.part), index('chat_messages_task_idx').on(t.taskId), index('chat_messages_id_idx').on(t.id),
  index('chat_messages_delivery_idx').on(t.conversationId,t.visibleAt,t.id),
  index('chat_messages_ranking_reply_idx').on(t.visibleAt,t.conversationId)
    .where(sql`${t.role} = 'assistant' and ${t.part} = 1 and ${t.taskId} is not null`),
  index('chat_messages_pending_reply_idx').on(t.conversationId,t.turn).where(sql`${t.role} = 'user' and ${t.part} = 0 and ${t.taskId} is null and ${t.replyRoundId} is null and ${t.replyLanguage} is not null`),
  index('chat_messages_reply_round_idx').on(t.replyRoundId,t.turn,t.part).where(sql`${t.replyRoundId} is not null`),
]);

// 记录私有照片、生成尝试、心动券快照与已保存的对象。
export const chatPhotos = pgTable('chat_photos', {
  id: uuid('id'), userId: uuid('user_id'), characterId: uuid('character_id'),
  conversationId: uuid('conversation_id'), taskId: uuid('task_id'), characterName: text('character_name'),
  status: text('status'), cost: integer('cost'), prompt: text('prompt'),
  provider: text('provider'), location: text('location'), objectKey: text('object_key'), mimeType: text('mime_type'),
  finishedAt: timestamp('finished_at', {withTimezone:true}),
}, t => [
  index('chat_photos_id_idx').on(t.id),
  index('chat_photos_pending_idx').on(t.taskId).where(sql`${t.status} = 'pending'`),
  index('chat_photos_album_idx').on(t.userId,t.finishedAt,t.id).where(sql`${t.status} = 'ready'`),
  index('chat_photos_card_idx').on(t.conversationId,t.status),
]);

// 记录原始录音和角色语音卡片，媒体对象通过所属会话鉴权。
export const chatVoices=pgTable('chat_voices',{
  id:uuid('id'),conversationId:uuid('conversation_id'),taskId:uuid('task_id'),status:text('status'),cost:integer('cost'),
  durationMs:integer('duration_ms'),provider:text('provider'),location:text('location'),objectKey:text('object_key'),mimeType:text('mime_type'),
},t=>[index('chat_voices_id_idx').on(t.id),index('chat_voices_task_idx').on(t.taskId).where(sql`${t.status}='pending'`)]);

// 主动开场单独记录触发与结果，同一记录只允许领取一次。
export const chatOpenings = pgTable('chat_openings', {
  id: uuid('id'), userId: uuid('user_id'), characterId: uuid('character_id'), kind: text('kind'),
  status: text('status'), reason: text('reason'),
  localDay: text('local_day'), memoryId: uuid('memory_id'), memoryVersion: integer('memory_version'),
  dueAt: timestamp('due_at', { withTimezone: true }), expiresAt: timestamp('expires_at', { withTimezone: true }),
  leaseUntil: timestamp('lease_until', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
}, t => [
  index('chat_openings_id_idx').on(t.id),
  index('chat_openings_user_kind_idx').on(t.userId,t.kind),
  index('chat_openings_user_character_idx').on(t.userId,t.characterId),
  index('chat_openings_user_visit_day_idx').on(t.userId,t.localDay).where(sql`${t.kind} = 'return-visit'`),
  index('chat_openings_timed_memory_idx').on(t.memoryId).where(sql`${t.kind} = 'memory-timed' and ${t.status} = 'queued'`),
  index('chat_openings_due_idx').on(t.dueAt,t.id).where(sql`${t.status} = 'queued'`),
  index('chat_openings_expiry_idx').on(t.expiresAt).where(sql`${t.status} = 'queued'`),
  index('chat_openings_lease_idx').on(t.leaseUntil).where(sql`${t.status} = 'running'`),
]);

// 同一批用户消息共用一个逻辑轮次，重新执行时保留轮次 ID 与原消息。
export const chatReplyRounds = pgTable('chat_reply_rounds', {
  id: uuid('id'),
  conversationId: uuid('conversation_id'),
  throughTurn: integer('through_turn'),
  language: text('language'),
  status: text('status'),
  activeTaskId: uuid('active_task_id'),
  readAt: timestamp('read_at', { withTimezone: true }),
  firstVisibleAt: timestamp('first_visible_at', { withTimezone: true }),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  closeReason: text('close_reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, t => [
  index('chat_reply_rounds_id_idx').on(t.id),
  index('chat_reply_rounds_conversation_status_idx').on(t.conversationId,t.status,t.createdAt),
  index('chat_reply_rounds_active_task_idx').on(t.activeTaskId).where(sql`${t.activeTaskId} is not null`),
]);

// 保留记忆来源和去重摘要，删除后的正文与日期会清空。
export const chatMemories = pgTable('chat_memories', {
  id: uuid('id'), conversationId: uuid('conversation_id'), text: text('text'), date: text('memory_date'), time: text('memory_time'),
  expiresAt: timestamp('expires_at', { withTimezone: true }), reminderOnly: boolean('reminder_only'),
  contentKey: text('content_key'), previousKeys: text('previous_keys').array(), version: integer('version'),
  sourceMessageId: uuid('source_message_id'), sourceTaskId: uuid('source_task_id'), sourceTurn: integer('source_turn'),
  updatedAt: timestamp('updated_at', { withTimezone: true }), changedAt: timestamp('changed_at', { withTimezone: true }),
}, t => [
  index('chat_memories_lookup_idx').on(t.conversationId,t.id),
  index('chat_memories_active_idx').on(t.conversationId,t.updatedAt,t.id).where(sql`${t.text} is not null`),
  index('chat_memories_reminder_date_idx').on(t.conversationId,t.date).where(sql`${t.text} is not null and ${t.time} is null`),
  index('chat_memories_key_idx').on(t.conversationId,t.contentKey),
  index('chat_memories_changed_idx').on(t.conversationId,t.changedAt).where(sql`${t.changedAt} is not null`),
  index('chat_memories_source_idx').on(t.conversationId,t.sourceMessageId).where(sql`${t.changedAt} is not null`),
  index('chat_memories_task_idx').on(t.conversationId,t.sourceTaskId).where(sql`${t.changedAt} is not null`),
]);
