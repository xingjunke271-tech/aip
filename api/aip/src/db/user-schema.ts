import {boolean,index,integer,pgTable,text,timestamp,uuid} from 'drizzle-orm/pg-core';
// 客户端身份与后台管理员账号完全分离，业务唯一性由注册服务事务锁保证。
export const users=pgTable('users',{
  id:uuid('id'),email:text('email'),passwordHash:text('password_hash'),status:text('status').default('active'),banReason:text('ban_reason'),version:integer('version').default(1),emailVerifiedAt:timestamp('email_verified_at',{withTimezone:true}),lastLoginAt:timestamp('last_login_at',{withTimezone:true}),createdAt:timestamp('created_at',{withTimezone:true}).defaultNow(),updatedAt:timestamp('updated_at',{withTimezone:true}).defaultNow(),
},t=>[index('users_id_idx').on(t.id),index('users_email_idx').on(t.email),index('users_status_created_idx').on(t.status,t.createdAt,t.id)]);
export const userProfiles=pgTable('user_profiles',{
  userId:uuid('user_id'),nickname:text('nickname'),signature:text('signature'),avatarPath:text('avatar_path'),gender:text('gender'),updatedAt:timestamp('updated_at',{withTimezone:true}).defaultNow(),
  avatarProvider:text('avatar_provider'),avatarLocation:text('avatar_location'),
},t=>[index('user_profiles_user_idx').on(t.userId)]);
export const userPreferences=pgTable('user_preferences',{
  publicRanking:boolean('public_ranking').default(false),
  receiveVoice:boolean('receive_voice').default(true),
  autoUnlockVoice:boolean('auto_unlock_voice').default(false),
  autoUnlockImage:boolean('auto_unlock_image').default(false),
  userId:uuid('user_id'),language:text('language').default('zh-CN'),timezone:text('timezone'),timezoneSetAt:timestamp('timezone_set_at',{withTimezone:true}),updatedAt:timestamp('updated_at',{withTimezone:true}).defaultNow(),
},t=>[index('user_preferences_user_idx').on(t.userId)]);
export const userSessions=pgTable('user_sessions',{
  id:uuid('id'),userId:uuid('user_id'),tokenHash:text('token_hash'),expiresAt:timestamp('expires_at',{withTimezone:true}),revokedAt:timestamp('revoked_at',{withTimezone:true}),createdAt:timestamp('created_at',{withTimezone:true}).defaultNow(),
  refreshTokenHash:text('refresh_token_hash'),passwordFingerprint:text('password_fingerprint'),
},t=>[index('user_sessions_token_idx').on(t.tokenHash),index('user_sessions_user_idx').on(t.userId),index('user_sessions_refresh_idx').on(t.refreshTokenHash)]);
