import {customType,index,inet,integer,jsonb,pgTable,text,timestamp,uuid} from 'drizzle-orm/pg-core';
import type {FeedbackDiagnostics} from '@aip/contracts';

const binary = customType<{data: Buffer}>({
  // 将截图内容保存为 PostgreSQL 二进制数据。
  dataType: () => 'bytea',
});
export const feedback=pgTable('feedback',{
  diagnostics: jsonb('diagnostics').$type<FeedbackDiagnostics>(),
  submittedIp: inet('submitted_ip'),
  id:uuid('id'),userId:uuid('user_id'),title:text('title'),content:text('content'),category:text('category').default('other'),contact:text('contact'),status:text('status').default('pending'),version:integer('version').default(1),handlerAdminId:uuid('handler_admin_id'),createdAt:timestamp('created_at',{withTimezone:true}).defaultNow(),updatedAt:timestamp('updated_at',{withTimezone:true}).defaultNow(),closedAt:timestamp('closed_at',{withTimezone:true}),
},t=>[index('feedback_id_idx').on(t.id),index('feedback_status_created_idx').on(t.status,t.createdAt,t.id),index('feedback_user_created_idx').on(t.userId,t.createdAt)]);
export const feedbackEntries=pgTable('feedback_entries',{
  id:uuid('id'),feedbackId:uuid('feedback_id'),adminUserId:uuid('admin_user_id'),kind:text('kind'),content:text('content'),status:text('status'),createdAt:timestamp('created_at',{withTimezone:true}).defaultNow(),
},t=>[index('feedback_entries_feedback_idx').on(t.feedbackId,t.createdAt,t.id)]);
export const feedbackAttachments = pgTable('feedback_attachments', {
  id: uuid('id'),
  feedbackId: uuid('feedback_id'),
  contentType: text('content_type'),
  content: binary('content'),
  position: integer('position'),
}, t => [index('feedback_attachments_feedback_idx').on(t.feedbackId, t.position)]);
