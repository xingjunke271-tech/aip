import { sessionCookieSecurity } from '../../infrastructure/session-cookie.js';
import { createHash, randomBytes, scrypt as derive, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import multipart from '@fastify/multipart';
import { createStorageRegistry } from '../file/storage.js';
import { registerFileRoutes } from '../file/file.routes.js';
import { registerAdminManagement } from './admin-management.js';
import { registerAdminInitialization } from './admin-initialization.js';
import { registerCharacterRoutes } from '../character/character.routes.js';
import { registerUserManagement } from '../user-management/user-management.routes.js';
import { registerFeedbackRoutes } from '../feedback/feedback.routes.js';
import type { NotifyClientFeedback } from '../feedback/feedback-notifications.js';
import { registerAIRoutes } from '../ai/ai.routes.js';
import { registerAdminAssetRoutes } from '../chat/assets/admin-assets.routes.js';
import { registerAdminCommerce } from '../commerce/admin-commerce.routes.js';
import type { NotifyClientAccount } from '../commerce/account-overview.js';

const scrypt = promisify(derive);
export const permissions = [
  { code: 'ai.manage', name: '查看 AI 连接与测试模型' },
  { code: 'admin.write', name: '维护管理员与分配角色' },
  { code: 'audit.read', name: '查看操作审计' },
  { code: 'file.upload', name: '管理本人资源与标签' },
  { code: 'admin.read', name: '查看管理员' }, { code: 'role.read', name: '查看角色权限' },
  { code: 'role.write', name: '维护角色权限' }, { code: 'character.read', name: '查看业务角色' },
  { code: 'character.write', name: '维护业务角色' }, { code: 'user.read', name: '查看客户端用户' },
  { code: 'feedback.read', name: '查看反馈' },
  { code:'user.write',name:'维护客户端用户与封禁' },
  { code:'feedback.write',name:'处理反馈与回复' },
  { code:'asset.read',name:'查看道具目录' },
  { code:'asset.write',name:'维护道具目录与价格' },
  { code:'commerce.read',name:'查看充值和会员套餐' },
  { code:'commerce.write',name:'管理套餐与聊天模型' },
  { code:'commerce.orders',name:'查看充值和会员订单' },
  { code:'commerce.grant',name:'为用户充值和开通会员' },
  { code:'affinity.read',name:'查看好感度变动记录' },
];
const loginSchema = z.object({ username: z.string().trim().min(1).max(80), password: z.string().min(1).max(128) }).strict();
const cookieName = 'aip_admin_session';
const tokenHash = (value: string) => createHash('sha256').update(value).digest('hex');

// 使用随机盐生成后台独立密码摘要。
export async function hashAdminPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  const key = await scrypt(password, salt, 64) as Buffer;
  return `${salt}:${key.toString('hex')}`;
}

// 注册后台独立会话和权限接口，所有业务接口在入口统一鉴权。
export function registerAdminRoutes(app: FastifyInstance, pool: pg.Pool, storage = createStorageRegistry(), notifyFeedback?:NotifyClientFeedback,notifyAccount?:NotifyClientAccount) {
  app.register(async (admin) => {
    registerAdminInitialization(admin, pool, permissions.map((p) => p.code), hashAdminPassword);
    admin.setErrorHandler((error, request, reply) => {
      const failure = error as { statusCode?: number; message?: string };
      const status = failure.statusCode && failure.statusCode >= 400 && failure.statusCode < 500 ? failure.statusCode : 500;
      if (status === 500) request.log.error({ event: 'admin_request_failed', requestId: request.id });
      return reply.code(status).send({ error: { message: status === 500 ? '操作失败，请稍后重试' : failure.message }, requestId: request.id });
    });
    admin.post('/auth/login', { bodyLimit: 4096 }, async (request, reply) => {
      // 同源 JSON 登录，拒绝跨站 Cookie 写入。
      if (request.headers['sec-fetch-site'] === 'cross-site') return reply.code(403).send({ error: { message: '请求来源无效' } });
      const parsed = loginSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: { message: '请输入有效的账号和密码' } });
      const rateClient = await pool.connect();
      let limited = false;
      try {
        await rateClient.query('begin');
        const ipHash = tokenHash(request.ip);
        await rateClient.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`admin-login:${ipHash}`]);
        const count = await rateClient.query("select count(*)::int as total from admin_login_attempts where ip_hash = $1 and created_at > now() - interval '1 minute'", [ipHash]);
        limited = count.rows[0].total >= 10;
        if (!limited) await rateClient.query('insert into admin_login_attempts (ip_hash) values ($1)', [ipHash]);
        await rateClient.query('commit');
      } catch (error) { await rateClient.query('rollback'); throw error; } finally { rateClient.release(); }
      if (limited) return reply.code(429).send({ error: { message: '尝试过多，请稍后再试' } });
      const result = await pool.query('select * from admin_users where username = $1', [parsed.data.username]);
      const user = result.rows.length === 1 ? result.rows[0] : undefined;
      const [salt, expected] = String(user?.password_hash ?? 'invalid:').split(':');
      const actual = await scrypt(parsed.data.password, salt!, 64) as Buffer;
      const expectedKey = Buffer.from(expected ?? '', 'hex');
      if (!user || user.status !== 'active' || actual.length !== expectedKey.length || !timingSafeEqual(actual, expectedKey)) return reply.code(401).send({ error: { message: '账号或密码错误' } });
      const token = randomBytes(32).toString('hex');
      await pool.query("insert into admin_sessions (admin_user_id, token_hash, expires_at) values ($1, $2, now() + interval '8 hours')", [user.id, tokenHash(token)]);
      const secure = sessionCookieSecurity(reply.request);
      reply.header('Set-Cookie', [
        `${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/api/admin/v1; Max-Age=28800${secure}`,
        `aip_admin_ticket=1; SameSite=Strict; Path=/; Max-Age=28800${secure}`,
      ]);
      return { data: { displayName: user.display_name } };
    });
    admin.register(async (secured) => {
      secured.addHook('onSend', async (_request, reply, payload) => {
        if (reply.statusCode === 401) reply.header('Set-Cookie', `aip_admin_ticket=; SameSite=Strict; Path=/; Max-Age=0${sessionCookieSecurity(reply.request)}`);
        return payload;
      });
      await secured.register(multipart, { limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 1, parts: 2, fieldSize: 512, fieldNameSize: 50 } });
      secured.addHook('preHandler', async (request, reply) => {
        if (request.headers['sec-fetch-site'] === 'cross-site') return reply.code(403).send({ error: { message: '请求来源无效' } });
        const token = request.headers.cookie?.split(';').map((v) => v.trim()).find((v) => v.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
        if (!token || !/^[a-f0-9]{64}$/.test(token)) return reply.code(401).send({ error: { message: '请先登录管理后台' } });
        const result = await pool.query("select u.id, u.username, u.display_name, u.role_ids from admin_sessions s join admin_users u on u.id = s.admin_user_id where s.token_hash = $1 and s.expires_at > now() and u.status = 'active'", [tokenHash(token)]);
        if (result.rows.length !== 1) return reply.code(401).send({ error: { message: '登录已失效' } });
        const user = result.rows[0];
        const roles = await pool.query('select code, permissions from admin_roles where id = any($1::uuid[])', [user.role_ids ?? []]);
        const codes = [...new Set<string>(roles.rows.flatMap((r) => r.permissions ?? []))];
        const superAdmin = roles.rows.some((r) => r.code === 'super_admin');
        const required = request.routeOptions.config as { permission?: string };
        if (required.permission && !superAdmin && !codes.includes(required.permission)) return reply.code(403).send({ error: { message: '没有操作权限' } });
        (request as typeof request & { admin: unknown }).admin = { id: user.id, username: user.username, displayName: user.display_name, superAdmin, permissions: superAdmin ? permissions.map((p) => p.code) : codes };
      });
      registerFileRoutes(secured, pool, storage);
      registerCharacterRoutes(secured, pool, storage);
      registerAIRoutes(secured, pool, storage);
      registerUserManagement(secured,pool);
      registerFeedbackRoutes(secured,pool,notifyFeedback);
      registerAdminAssetRoutes(secured,pool);
      registerAdminCommerce(secured,pool,notifyAccount);
      registerAdminManagement(secured, pool, permissions.map((p) => p.code), hashAdminPassword);
      secured.get('/auth/me', async (request) => ({ data: (request as typeof request & { admin: unknown }).admin }));
      secured.post('/auth/logout', async (request, reply) => {
        const token = request.headers.cookie?.split(';').map((v) => v.trim()).find((v) => v.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
        await pool.query('delete from admin_sessions where token_hash = $1', [tokenHash(token ?? '')]);
        const secure = sessionCookieSecurity(reply.request);
        reply.header('Set-Cookie', [
          `${cookieName}=; HttpOnly; SameSite=Strict; Path=/api/admin/v1; Max-Age=0${secure}`,
          `aip_admin_ticket=; SameSite=Strict; Path=/; Max-Age=0${secure}`,
        ]);
        return { data: true };
      });
      secured.get('/roles', { config: { permission: 'role.read' } }, async () => ({ data: (await pool.query('select * from admin_roles order by created_at limit 100')).rows, permissions }));

    });
  }, { prefix: '/api/admin/v1' });
}
