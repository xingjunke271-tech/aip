import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const aiSettings = pgTable('ai_settings', {
  id: text('id'), models: jsonb('models'), runtime: jsonb('runtime').default({}), version: integer('version'),
  limits: jsonb('limits').default({ concurrency:2, capacity:50, extraConcurrency:0, priorityCapacity:20 }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, t => [index('ai_settings_id_idx').on(t.id)]);

export const aiConnections = pgTable('ai_connections', {
  id: text('id'), encryptedKey: text('encrypted_key'), keyHint: text('key_hint'), version: integer('version'),
  encryptionContext: text('encryption_context'),
  balanceResult:jsonb('balance_result'),balanceNextRefreshAt:timestamp('balance_next_refresh_at',{withTimezone:true}).default(sql`now() + interval '4 hours'`),balanceLeaseToken:uuid('balance_lease_token'),balanceLeaseUntil:timestamp('balance_lease_until',{withTimezone:true}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(), updatedBy: uuid('updated_by'),
}, t => [index('ai_connections_id_idx').on(t.id)]);

export const aiTasks = pgTable('ai_tasks', {
  id: uuid('id'), adminUserId: uuid('admin_user_id'), kind: text('kind'), status: text('status'),
  chatRoundId: uuid('chat_round_id'),
  chatRetryRequestId: uuid('chat_retry_request_id'),
  input: jsonb('input'), result: jsonb('result'), errorCode: text('error_code'), errorMessage: text('error_message'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  estimatedDurationMs: integer('estimated_duration_ms'),
  startedAt: timestamp('started_at', { withTimezone: true }), finishedAt: timestamp('finished_at', { withTimezone: true }),
  queueScope: text('queue_scope').default('chat'), queuePriority: integer('queue_priority').default(10),
  leaseToken: uuid('lease_token'), leaseUntil: timestamp('lease_until', { withTimezone: true }),
  wakePending: boolean('wake_pending').default(true),
  deadlineAt: timestamp('deadline_at', { withTimezone: true }),
}, t => [
  index('ai_tasks_id_idx').on(t.id),
  index('ai_tasks_owner_time_idx').on(t.adminUserId, t.createdAt),
  index('ai_tasks_status_deadline_idx').on(t.status, t.deadlineAt),
  index('ai_tasks_claim_idx').on(t.queueScope,t.status,t.queuePriority,t.createdAt,t.id),
  index('ai_tasks_lease_idx').on(t.queueScope,t.leaseUntil),
  index('ai_tasks_wake_idx').on(t.wakePending,t.status),
  index('ai_tasks_image_duration_idx').on(t.queueScope,sql`(${t.input}->>'modelId')`,sql`(${t.input}->>'expectedModel')`,t.finishedAt.desc(),t.id.desc())
    .where(sql`${t.status}='completed' and ${t.queueScope} in ('image','image-edit') and ${t.finishedAt}>${t.createdAt}`),
  index('ai_tasks_speech_duration_idx').on(t.queueScope,sql`(${t.input}->>'modelId')`,sql`(${t.input}->>'expectedModel')`,t.finishedAt.desc(),t.id.desc())
    .where(sql`${t.status}='completed' and ${t.queueScope}='speech' and ${t.finishedAt}>${t.createdAt}`),
  index('ai_tasks_chat_round_idx').on(t.chatRoundId,t.createdAt,t.id).where(sql`${t.chatRoundId} is not null`),
  index('ai_tasks_chat_retry_request_idx').on(t.chatRetryRequestId).where(sql`${t.chatRetryRequestId} is not null`),
]);

export const aiProviderBalances=pgTable('ai_provider_balances',{
  provider:text('provider'),result:jsonb('result'),nextRefreshAt:timestamp('next_refresh_at',{withTimezone:true}).default(sql`now() + interval '4 hours'`),leaseToken:uuid('lease_token'),leaseUntil:timestamp('lease_until',{withTimezone:true}),updatedAt:timestamp('updated_at',{withTimezone:true}).defaultNow(),
},t=>[index('ai_provider_balances_provider_idx').on(t.provider)]);
