import 'dotenv/config';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { hashAdminPassword, permissions } from '../modules/administration/admin.routes.js';

const username = process.env.ADMIN_USERNAME?.trim();
const password = process.env.ADMIN_PASSWORD;
if (!username || !/^[a-zA-Z0-9_@.-]{3,80}$/.test(username) || !password || password.length < 6 || password.length > 128) throw new Error('请设置 ADMIN_USERNAME 及 6–128 位 ADMIN_PASSWORD');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgresql://aip:aip_local_only@127.0.0.1:5432/aip' });
const passwordHash = await hashAdminPassword(password);
const client = await pool.connect();
try {
  await client.query('begin');
  await client.query("select pg_advisory_xact_lock(hashtextextended('admin-security', 0))");
  if ((await client.query('select id from admin_users limit 1')).rowCount) throw new Error('已存在管理员，不允许重复初始化');
  const superId = randomUUID();
  for (const role of [
    { id: superId, code: 'super_admin', name: '超级管理员', permissions: permissions.map((p) => p.code) },
    { id: randomUUID(), code: 'operations', name: '运营', permissions: ['character.read', 'character.write', 'role.read'] },
    { id: randomUUID(), code: 'support', name: '客服', permissions: ['user.read', 'feedback.read'] },
  ]) await client.query('insert into admin_roles (id, code, name, permissions) values ($1,$2,$3,$4)', [role.id, role.code, role.name, JSON.stringify(role.permissions)]);
  await client.query("insert into admin_users (username, password_hash, display_name, role_ids) values ($1,$2,'超级管理员',$3)", [username, passwordHash, JSON.stringify([superId])]);
  await client.query('commit');
  console.log('管理员初始化完成');
} catch (error) { await client.query('rollback'); throw error; } finally { client.release(); await pool.end(); }
