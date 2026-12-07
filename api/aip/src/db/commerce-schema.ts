import { boolean, index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { CommerceOffer, MembershipTerm } from '@aip/contracts';

export const rechargePackages = pgTable('recharge_packages', {
  id: uuid('id'), name: text('name'), priceCents: integer('price_cents'), stars: integer('stars'),
  enabled: boolean('enabled').default(true), version: integer('version').default(1),
}, t => [index('recharge_packages_id_idx').on(t.id)]);

export const membershipPackages = pgTable('membership_packages', {
  months: integer('months'), plusPriceCents: integer('plus_price_cents'), plusx5PriceCents: integer('plus_x5_price_cents'),
  dailyChats: integer('daily_chats'), checkInTickets: integer('check_in_tickets'),
  enabled: boolean('enabled').default(true), version: integer('version').default(1),
}, t => [index('membership_packages_months_idx').on(t.months)]);

export const membershipBenefits = pgTable('membership_benefits', {
  id: text('id'), dailyChats: integer('daily_chats'), version: integer('version').default(1),
}, t => [index('membership_benefits_id_idx').on(t.id)]);

export const commerceOrders = pgTable('commerce_orders', {
  id: uuid('id'), userId: uuid('user_id'), requestId: uuid('request_id'),
  kind: text('kind'), payment: text('payment'), status: text('status'),
  quote: jsonb('quote').$type<CommerceOffer>(), term: jsonb('term').$type<MembershipTerm>(),
  paidAt: timestamp('paid_at', { withTimezone: true }),
}, t => [
  index('commerce_orders_id_idx').on(t.id),
  index('commerce_orders_request_idx').on(t.userId, t.requestId),
  index('commerce_orders_user_time_idx').on(t.userId, t.paidAt, t.id),
  index('commerce_orders_time_idx').on(t.paidAt, t.id),
]);

export const membershipTerms = pgTable('membership_terms', {
  orderId: uuid('order_id'), userId: uuid('user_id'), tier: text('tier'), months: integer('months'),
  startAt: timestamp('start_at', { withTimezone: true }), endAt: timestamp('end_at', { withTimezone: true }),
  dailyChats: integer('daily_chats'), checkInTickets: integer('check_in_tickets'),
}, t => [index('membership_terms_user_end_idx').on(t.userId,t.endAt)]);

export const membershipRouting = pgTable('membership_routing', {
  id: text('id'), modelId: text('model_id'), ordinaryModelId: text('ordinary_model_id'), version: integer('version').default(1),
}, t => [index('membership_routing_id_idx').on(t.id)]);

export const chatQuotaAccounts = pgTable('chat_quota_accounts', {
  userId: uuid('user_id'), permanent: integer('permanent'),
}, t => [index('chat_quota_accounts_user_idx').on(t.userId)]);

export const chatQuotaDays = pgTable('chat_quota_days', {
  userId: uuid('user_id'), day: text('day'), dailyUsed: integer('daily_used').default(0),
  checkInUsed: integer('check_in_used').default(0), checkInChats: integer('check_in_chats').default(0),
  checkInPosition: integer('check_in_position'), checkInReward: jsonb('check_in_reward'),
}, t => [index('chat_quota_days_user_day_idx').on(t.userId,t.day)]);
