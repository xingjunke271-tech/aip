import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';

const idSchema = z.object({ id: z.uuid() });
const userSchema = z.object({
  username: z.string().trim().regex(/^[a-zA-Z0-9_@.-]{3,80}$/),
  displayName: z.string().trim().min(1).max(60),
  status: z.enum(['active', 'disabled']),
  roleIds: z.array(z.uuid()).max(30).refine((ids) => new Set(ids).size === ids.length),
}).strict();
const createSchema = userSchema.extend({ password: z.string().min(6).max(128) });
class ManagementError extends Error {
  constructor(public statusCode: number, message: string) { super(message); }
}

// 注册管理员维护与角色编辑入口，权限变更使用统一事务锁串行化。
export function registerAdminManagement(app: FastifyInstance, pool: pg.Pool, permissionCodes: string[], hashPassword: (password: string) => Promise<string>) {
  const paging = { page: z.coerce.number().int().min(1).max(100000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) };
  app.get('/admins', { config: { permission: 'admin.read' } }, async (request, reply) => {
    const parsed = z.object({ ...paging, keyword: z.string().trim().max(80).default(''), status: z.enum(['active', 'disabled', '']).default('') }).strict().safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: { message: '搜索或分页参数无效' } });
    const { page, pageSize, keyword, status } = parsed.data;
    const values = [keyword, status];
    const where = "where ($1='' or strpos(lower(username),lower($1))>0 or strpos(lower(display_name),lower($1))>0) and ($2='' or status=$2)";
    const rows = await pool.query(`select id,username,display_name,status,role_ids,created_at from admin_users ${where} order by created_at desc,id desc limit $3 offset $4`, [...values, pageSize, (page - 1) * pageSize]);
    const count = await pool.query(`select count(*)::int as total from admin_users ${where}`, values);
    return { data: rows.rows, pagination: { page, pageSize, total: count.rows[0].total } };
  });
  app.get('/audit-logs', { config: { permission: 'audit.read' } }, async (request, reply) => {
    const parsed = z.object({ ...paging, operator: z.string().trim().max(80).default(''), action: z.enum(['', 'admin.create', 'admin.update', 'role.create', 'role.update', 'role.delete', 'character.create', 'character.update', 'character.publish', 'character.offline', 'character.greetings.update','user.profile.update','user.ban','user.unban','feedback.handle']).default('') }).strict().safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: { message: '审计查询参数无效' } });
    const { page, pageSize, operator, action } = parsed.data;
    const where = "where ($1='' or strpos(lower(u.username),lower($1))>0 or strpos(lower(u.display_name),lower($1))>0) and ($2='' or l.action=$2)";
    const rows = await pool.query(`select l.id,l.admin_user_id,l.action,l.target_id,l.created_at,u.username,u.display_name from admin_audit_logs l left join admin_users u on u.id=l.admin_user_id ${where} order by l.created_at desc,l.id desc limit $3 offset $4`, [operator, action, pageSize, (page - 1) * pageSize]);
    const count = await pool.query(`select count(*)::int as total from admin_audit_logs l left join admin_users u on u.id=l.admin_user_id ${where}`, [operator, action]);
    return { data: rows.rows, pagination: { page, pageSize, total: count.rows[0].total } };
  });
  app.get('/role-options', { config: { permission: 'admin.read' } }, async (request) => {
    const actor = (request as FastifyRequest & { admin: { superAdmin: boolean; permissions: string[] } }).admin;
    const rows = (await pool.query('select id,code,name,permissions from admin_roles order by created_at')).rows;
    return { data: rows.map((r) => ({ id: r.id, code: r.code, name: r.name, assignable: actor.superAdmin || (r.code !== 'super_admin' && (r.permissions ?? []).every((p: string) => actor.permissions.includes(p))) })) };
  });
  const roleSchema = z.object({ name: z.string().trim().min(1).max(60), permissions: z.array(z.string().refine((code) => permissionCodes.includes(code))).max(50).refine((codes) => new Set(codes).size === codes.length) }).strict();
  // 在安全事务内读取当前操作者与权限，拒绝过期授权和权限越级。
  async function mutate(request: FastifyRequest, permission: string, action: string, targetId: string, operation: (client: pg.PoolClient, actor: { id: string; superAdmin: boolean; permissions: string[] }) => Promise<void>) {
    const actorId = (request as FastifyRequest & { admin: { id: string } }).admin.id;
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query("select pg_advisory_xact_lock(hashtextextended('admin-security', 0))");
      const user = (await client.query("select * from admin_users where id=$1 and status='active'", [actorId])).rows;
      if (user.length !== 1) throw new ManagementError(401, '登录已失效');
      const roles = (await client.query('select * from admin_roles where id=any($1::uuid[])', [user[0].role_ids ?? []])).rows;
      const actor = { id: actorId, superAdmin: roles.some((r) => r.code === 'super_admin'), permissions: roles.flatMap((r) => r.permissions ?? []) as string[] };
      if (!actor.superAdmin && !actor.permissions.includes(permission)) throw new ManagementError(403, '没有操作权限');
      await operation(client, actor);
      // 必须至少保留一名启用的超级管理员，所有身份变更共用同一锁。
      const count = await client.query("select count(*)::int as total from admin_users u where u.status='active' and exists (select 1 from admin_roles r where r.code='super_admin' and u.role_ids @> jsonb_build_array(r.id::text))");
      if (count.rows[0].total < 1) throw new ManagementError(409, '至少保留一名启用的超级管理员');
      await client.query('insert into admin_audit_logs (admin_user_id,action,target_id) values ($1,$2,$3)', [actorId, action, targetId]);
      await client.query('commit');
      return { data: { id: targetId } };
    } catch (error) { await client.query('rollback'); throw error; } finally { client.release(); }
  }
  // 检查分配角色真实存在，且不超出操作者权限。
  async function validateRoles(client: pg.PoolClient, ids: string[], actor: { superAdmin: boolean; permissions: string[] }) {
    const roles = (await client.query('select * from admin_roles where id=any($1::uuid[])', [ids])).rows;
    if (roles.length !== ids.length) throw new ManagementError(400, '所选角色已不存在，请刷新后重试');
    if (!actor.superAdmin && roles.some((role) => role.code === 'super_admin' || (role.permissions ?? []).some((p: string) => !actor.permissions.includes(p)))) throw new ManagementError(403, '不能分配超出自身权限的角色');
  }
  app.post('/admins', { config: { permission: 'admin.write' } }, async (request, reply) => {
    const parsed = createSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: { message: '请填写有效账号、姓名、角色及 6–128 位密码' } });
    const { username, displayName, roleIds, status, password } = parsed.data;
    const passwordHash = await hashPassword(password);
    const id = randomUUID();
    return mutate(request, 'admin.write', 'admin.create', id, async (client, actor) => {
      await validateRoles(client, roleIds, actor);
      if ((await client.query('select id from admin_users where username=$1', [username])).rowCount) throw new ManagementError(409, '账号已存在');
      await client.query('insert into admin_users (id,username,password_hash,display_name,status,role_ids) values ($1,$2,$3,$4,$5,$6)', [id, username, passwordHash, displayName, status, JSON.stringify(roleIds)]);
    });
  });
  app.post('/admins/:id', { config: { permission: 'admin.write' } }, async (request, reply) => {
    const params = idSchema.safeParse(request.params); const parsed = userSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: { message: '管理员信息无效' } });
    const { id } = params.data; const { username, displayName, status, roleIds } = parsed.data;
    return mutate(request, 'admin.write', 'admin.update', id, async (client, actor) => {
      const target = (await client.query('select * from admin_users where id=$1', [id])).rows;
      if (target.length !== 1) throw new ManagementError(404, '管理员不存在');
      const targetRoles = (await client.query('select code from admin_roles where id=any($1::uuid[])', [target[0].role_ids ?? []])).rows;
      if (!actor.superAdmin && targetRoles.some((r) => r.code === 'super_admin')) throw new ManagementError(403, '仅超级管理员可维护超级管理员');
      if (actor.id === id && status === 'disabled') throw new ManagementError(409, '不能停用当前登录账号');
      await validateRoles(client, roleIds, actor);
      if ((await client.query('select id from admin_users where username=$1 and id<>$2', [username, id])).rowCount) throw new ManagementError(409, '账号已存在');
      await client.query('update admin_users set username=$1,display_name=$2,status=$3,role_ids=$4 where id=$5', [username, displayName, status, JSON.stringify(roleIds), id]);
      if (status === 'disabled') await client.query('delete from admin_sessions where admin_user_id=$1', [id]);
    });
  });
  app.post('/roles/:id', { config: { permission: 'role.write' } }, async (request, reply) => {
    const params = idSchema.safeParse(request.params); const parsed = roleSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: { message: '角色信息或权限无效' } });
    const { id } = params.data;
    return mutate(request, 'role.write', 'role.update', id, async (client, actor) => {
      const roles = (await client.query('select * from admin_roles where id=$1', [id])).rows;
      if (roles.length !== 1) throw new ManagementError(404, '角色不存在');
      if (roles[0].code === 'super_admin') throw new ManagementError(409, '超级管理员角色为全权限，不能修改');
      if (!actor.superAdmin && ([...roles[0].permissions, ...parsed.data.permissions] as string[]).some((p) => !actor.permissions.includes(p))) throw new ManagementError(403, '不能维护超出自身权限的角色');
      await client.query('update admin_roles set name=$1,permissions=$2 where id=$3', [parsed.data.name, JSON.stringify(parsed.data.permissions), id]);
    });
  });
  app.post('/roles', { config: { permission: 'role.write' } }, async (request, reply) => {
    const parsed = roleSchema.extend({ code: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/) }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: { message: '角色名称、标识或权限无效' } });
    const { code, name, permissions: selected } = parsed.data;
    if (['super_admin', 'operations', 'support'].includes(code)) return reply.code(409).send({ error: { message: '内置角色标识不可占用' } });
    const id = randomUUID();
    return mutate(request, 'role.write', 'role.create', id, async (client, actor) => {
      if (!actor.superAdmin && selected.some((p) => !actor.permissions.includes(p))) throw new ManagementError(403, '不能授予超出自身的权限');
      if ((await client.query('select id from admin_roles where code=$1', [code])).rowCount) throw new ManagementError(409, '角色标识已存在');
      await client.query('insert into admin_roles (id,code,name,permissions) values ($1,$2,$3,$4)', [id, code, name, JSON.stringify(selected)]);
    });
  });
  app.post('/roles/:id/delete', { config: { permission: 'role.write' } }, async (request, reply) => {
    const parsed = idSchema.safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ error: { message: '角色标识无效' } });
    const { id } = parsed.data;
    return mutate(request, 'role.write', 'role.delete', id, async (client, actor) => {
      const roles = (await client.query('select * from admin_roles where id=$1', [id])).rows;
      if (roles.length !== 1) throw new ManagementError(404, '角色不存在或已删除');
      const role = roles[0];
      if (['super_admin', 'operations', 'support'].includes(role.code)) throw new ManagementError(409, '内置角色不可删除');
      if (!actor.superAdmin && (role.permissions ?? []).some((p: string) => !actor.permissions.includes(p))) throw new ManagementError(403, '不能删除超出自身权限的角色');
      if ((await client.query('select id from admin_users where role_ids @> $1::jsonb limit 1', [JSON.stringify([id])])).rowCount) throw new ManagementError(409, '角色已分配给管理员，请先取消分配');
      await client.query('delete from admin_roles where id=$1', [id]);
    });
  });
}
