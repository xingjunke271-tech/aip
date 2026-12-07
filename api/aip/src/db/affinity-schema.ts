import { boolean, index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const assetCatalog = pgTable('asset_catalog', {
  id: text('id'), kind: text('kind'), name: text('name'), icon: text('icon'),
  price: integer('price'), growth: integer('growth'), sortOrder: integer('sort_order'),
  enabled: boolean('enabled').default(true), version: integer('version').default(1),
}, t => [index('asset_catalog_id_idx').on(t.id)]);

export const characterAffinities = pgTable('character_affinities', {
  userId: uuid('user_id'), characterId: uuid('character_id'),
  value: integer('value'), highest: integer('highest'),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, t => [index('character_affinities_user_character_idx').on(t.userId, t.characterId),
  index('character_affinities_completed_idx').on(t.completedAt,t.userId).where(sql`${t.highest} >= 10000`)]);

export const characterAffinityEvents = pgTable('character_affinity_events', {
  userId: uuid('user_id'), characterId: uuid('character_id'), sourceId: uuid('source_id'),
  source: text('source'), day: text('day'), units: integer('units'), reason: text('reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
}, t => [
  index('character_affinity_events_source_idx').on(t.source, t.sourceId),
  index('character_affinity_events_day_idx').on(t.userId, t.characterId, t.day, t.source),
  index('character_affinity_events_time_idx').on(t.createdAt, t.sourceId),
]);

export const userAssetBalances = pgTable('user_asset_balances', {
  userId: uuid('user_id'), gifted: integer('gifted'), paid: integer('paid'),
  withdrawable: integer('withdrawable'), tickets: integer('tickets'),
}, t => [index('user_asset_balances_user_idx').on(t.userId)]);

export const userGiftInventory = pgTable('user_gift_inventory', {
  userId: uuid('user_id'), giftId: text('gift_id'), quantity: integer('quantity'),
}, t => [index('user_gift_inventory_user_gift_idx').on(t.userId, t.giftId)]);

export const userAssetOperations = pgTable('user_asset_operations', {
  userId: uuid('user_id'), requestId: uuid('request_id'), kind: text('kind'),
  input: jsonb('input'), result: jsonb('result'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
}, t => [index('user_asset_operations_user_request_idx').on(t.userId, t.requestId)]);
