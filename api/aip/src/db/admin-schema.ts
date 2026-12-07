import { index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const adminUsers = pgTable('admin_users', {
  id: uuid('id').defaultRandom(), username: text('username'), passwordHash: text('password_hash'),
  displayName: text('display_name'), status: text('status').default('active'), roleIds: jsonb('role_ids').$type<string[]>().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [index('admin_users_id_idx').on(t.id), index('admin_users_username_idx').on(t.username)]);

export const adminRoles = pgTable('admin_roles', {
  id: uuid('id').defaultRandom(), code: text('code'), name: text('name'),
  permissions: jsonb('permissions').$type<string[]>().default([]), createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [index('admin_roles_id_idx').on(t.id), index('admin_roles_code_idx').on(t.code)]);

export const adminSessions = pgTable('admin_sessions', {
  id: uuid('id').defaultRandom(), adminUserId: uuid('admin_user_id'), tokenHash: text('token_hash'),
  expiresAt: timestamp('expires_at', { withTimezone: true }), createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [index('admin_sessions_token_idx').on(t.tokenHash), index('admin_sessions_user_idx').on(t.adminUserId)]);

export const adminAuditLogs = pgTable('admin_audit_logs', {
  id: uuid('id').defaultRandom(), adminUserId: uuid('admin_user_id'), action: text('action'), targetId: text('target_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [index('admin_audit_logs_time_idx').on(t.createdAt)]);

export const adminLoginAttempts = pgTable('admin_login_attempts', {
  ipHash: text('ip_hash'), createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [index('admin_login_attempts_ip_time_idx').on(t.ipHash, t.createdAt)]);
