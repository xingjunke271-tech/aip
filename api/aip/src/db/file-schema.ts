import { index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const uploadedFiles = pgTable('uploaded_files', {
  id: uuid('id'), ownerAdminId: uuid('owner_admin_id'), provider: text('provider'), location: text('location'),
  objectKey: text('object_key'), posterKey: text('poster_key'), originalName: text('original_name'), mimeType: text('mime_type'), size: integer('size'),
  width: integer('width'), height: integer('height'), durationMs: integer('duration_ms'),
  tags: jsonb('tags').$type<string[]>().default([]), version: integer('version').default(1),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  status: text('status'), createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [index('uploaded_files_id_idx').on(t.id), index('uploaded_files_owner_idx').on(t.ownerAdminId), index('uploaded_files_owner_created_idx').on(t.ownerAdminId, t.createdAt, t.id), index('uploaded_files_tags_idx').using('gin', t.tags)]);
