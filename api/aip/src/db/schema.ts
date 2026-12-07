import { bigint, index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
export * from './admin-schema.js';
export * from './file-schema.js';
export * from './ai-schema.js';
export * from './commerce-schema.js';

// 角色基础资料为草稿，已发布快照独立保存。
export const characters = pgTable('characters', {
  id: uuid('id').defaultRandom(),
  name: text('name'),
  description: text('description'),
  // 兼容旧版管理请求及已保存的角色描述。
  publicDescription: text('public_description'),
  greeting: text('greeting'),
  gender: text('gender'),
  age: integer('age'),
  occupation: text('occupation'),
  signature: text('signature'),
  translations: jsonb('translations'),
  countryRegion: text('country_region'),
  // 保留已应用迁移的历史列，当前角色接口和表单不再使用。
  appearanceStyle: text('appearance_style'),
  tags: jsonb('tags').$type<string[]>().default([]),
  persona: text('persona'),
  coverFileId: uuid('cover_file_id'),
  photoReferenceFileId: uuid('photo_reference_file_id'),
  media: jsonb('media').$type<{ fileId: string; kind: 'image' | 'video' }[]>().default([]),
  voiceFileId: uuid('voice_file_id'),
  voiceReferenceText: text('voice_reference_text'),
  status: text('status').default('draft'),
  version: integer('version').default(1),
  sortOrder: integer('sort_order').default(0),
  publishedData: jsonb('published_data'),
  privateOwnerId: uuid('private_owner_id'),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (table) => [index('characters_id_idx').on(table.id), index('characters_status_sort_idx').on(table.status, table.sortOrder)]);

// 全局开场白已下线，保留历史配置表，避免迁移删除旧数据。
export const characterSettings = pgTable('character_settings', {
  id: text('id'),
  greetings: jsonb('greetings').$type<string[]>().default([]),
  version: integer('version').default(1),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (table) => [index('character_settings_id_idx').on(table.id)]);

// 累计统计读模型与角色草稿隔离，空值表示对应指标尚未采集。
export const characterStatistics = pgTable('character_statistics', {
  characterId: uuid('character_id'),
  likes: bigint('likes', { mode: 'number' }), // 历史点赞字段保留，不映射为收藏。
  favorites: bigint('favorites', { mode: 'number' }),
  chatStarts: bigint('chat_starts', { mode: 'number' }),
  // 历史浏览次数保留在库中，当前不再采集或展示。
  views: bigint('views', { mode: 'number' }),
  chatCredits: bigint('chat_credits', { mode: 'number' }),
  heartTickets: bigint('heart_tickets', { mode: 'number' }),
  images: bigint('images', { mode: 'number' }),
  audioMessages: bigint('audio_messages', { mode: 'number' }),
  videos: bigint('videos', { mode: 'number' }),
  callSeconds: bigint('call_seconds', { mode: 'number' }),
  sourceVersion: bigint('source_version', { mode: 'number' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (table) => [index('character_statistics_character_id_idx').on(table.characterId)]);

// 每位用户与角色之间最多保留一条有效收藏，通过事务锁防重。
export const characterFavorites = pgTable('character_favorites', {
  userId: uuid('user_id'),
  characterId: uuid('character_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (table) => [index('character_favorites_user_character_idx').on(table.userId,table.characterId)]);

// 仅用于验证多容器消费与幂等写入，不承载产品任务状态。
export const workerProbeResults = pgTable('worker_probe_results', {
  id: uuid('id'),
  workerId: text('worker_id'),
  completedAt: timestamp('completed_at', { withTimezone: true }).defaultNow(),
}, (table) => [index('worker_probe_results_id_idx').on(table.id)]);

export * from './user-schema.js';
export * from './feedback-schema.js';
export * from './chat-schema.js';
export * from './affinity-schema.js';
export * from './market-schema.js';
