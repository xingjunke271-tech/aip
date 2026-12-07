import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';

// 注册首次管理员初始化接口，只在数据库中没有后台账号时允许创建。
export function registerAdminInitialization(app: FastifyInstance, pool: pg.Pool, permissionCodes: string[], hashPassword: (password: string) => Promise<string>) {
  app.get('/auth/setup-status', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return { data: { needsSetup: !(await pool.query('select id from admin_users limit 1')).rowCount } };
  });
  app.post('/auth/setup', { bodyLimit: 4096 }, async (request, reply) => {
    if (request.headers['sec-fetch-site'] === 'cross-site') return reply.code(403).send({ error: { message: '请求来源无效' } });
    const parsed = z.object({ password: z.string().min(6).max(128) }).strict().safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: { message: '请输入 6–128 位密码' } });
    if ((await pool.query('select id from admin_users limit 1')).rowCount) return reply.code(409).send({ error: { message: '管理员已创建，请直接登录' } });
    const hash = await hashPassword(parsed.data.password);
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query("select pg_advisory_xact_lock(hashtextextended('admin-security', 0))");
      if ((await client.query('select id from admin_users limit 1')).rowCount) {
        await client.query('rollback'); return reply.code(409).send({ error: { message: '管理员已创建，请直接登录' } });
      }
      let superId = '';
      for (const template of [
        { code: 'super_admin', name: '超级管理员', permissions: permissionCodes },
        { code: 'operations', name: '运营', permissions: ['character.read', 'character.write', 'role.read'] },
        { code: 'support', name: '客服', permissions: ['user.read', 'feedback.read'] },
      ]) {
        const existing = (await client.query('select id from admin_roles where code=$1', [template.code])).rows;
        if (existing.length > 1) throw new Error('Duplicate initial role');
        const roleId = existing[0]?.id ?? randomUUID();
        if (!existing.length) await client.query('insert into admin_roles (id,code,name,permissions) values ($1,$2,$3,$4)', [roleId, template.code, template.name, JSON.stringify(template.permissions)]);
        if (template.code === 'super_admin') superId = roleId;
      }
      const id = randomUUID();
      await client.query("insert into admin_users (id,username,password_hash,display_name,status,role_ids) values ($1,'admin',$2,'超级管理员','active',$3)", [id, hash, JSON.stringify([superId])]);
      await client.query("insert into admin_audit_logs (admin_user_id,action,target_id) values ($1,'admin.create',$2)", [id, id]);
      await client.query('commit'); return { data: { username: 'admin' } };
    } catch (error) { await client.query('rollback'); throw error; } finally { client.release(); }
  });
}
