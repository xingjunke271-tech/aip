import { randomUUID } from 'node:crypto';
import type { ClientAccount } from '@aip/contracts';
import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { fileTypeFromBuffer } from 'file-type';
import { imageSize } from 'image-size';
import type pg from 'pg';
import { z } from 'zod';
import { clientError } from '../../locales/client-errors.js';
import type { createStorageRegistry } from '../file/storage.js';
import { clientAvatarUrlSql, isClientWriteOriginAllowed, readClientAccount } from './client-auth.routes.js';
import { scheduleOnboardingFirst } from '../chat/outreach/chat-opening.js';

type Registry = ReturnType<typeof createStorageRegistry>;
const imageLimit = 2 * 1024 * 1024;
const avatarMimes = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;
const extension = z.enum(['jpg','png','webp']);
const avatarPath = z.object({ file: z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(jpg|png|webp)$/) });
const profileInput = z.object({ nickname: z.string().trim().min(1).max(20), gender: z.enum(['男', '女']).optional() });
type AvatarRecord = { avatar_path: string | null; avatar_provider: string | null; avatar_location: string | null };

// 校验昵称、性别和单张可选头像，旧请求未传性别时保留原值。
async function readProfileEdit(request: FastifyRequest) {
  const fields: { nickname?: unknown; gender?: unknown } = {};
  let avatar: { body: Buffer; ext: keyof typeof avatarMimes } | undefined;
  if (!request.isMultipart()) return null;
  try {
    for await (const part of request.parts()) {
      if (part.type === 'field') {
        const name = part.fieldname;
        if ((name !== 'nickname' && name !== 'gender') || part.valueTruncated || name in fields) return null;
        fields[name] = part.value;
      } else {
        const body = await part.toBuffer();
        if (part.fieldname !== 'avatar' || !body.length || body.length > imageLimit || part.file.truncated) return null;
        const detected = await fileTypeFromBuffer(body).catch(() => undefined);
        const ext = extension.safeParse(detected?.ext);
        if (!ext.success || detected?.mime !== avatarMimes[ext.data]) return null;
        try {
          const { width, height } = imageSize(body);
          if (!width || width !== height) return null;
        } catch { return null; }
        avatar = { body, ext: ext.data };
      }
    }
  } catch (error) {
    if (error instanceof Error && 'statusCode' in error) return null;
    throw error;
  }
  const parsed = profileInput.safeParse(fields);
  return parsed.success ? { ...parsed.data, avatar } : null;
}

// 在用户锁内保存昵称、性别和头像引用，成功提交后清理旧对象。
async function saveProfileEdit(pool: pg.Pool, storage: Registry, userId: string, input: NonNullable<Awaited<ReturnType<typeof readProfileEdit>>>,
  notifyChatOpening?: () => void) {
  const avatar = input.avatar;
  const key = avatar ? `avatars/${userId}/${randomUUID()}.${avatar.ext}` : null;
  let db: pg.PoolClient | undefined;
  let previous: AvatarRecord | undefined;
  let firstGender = false;
  let commitStarted = false;
  try {
    if (key && avatar) await storage.active.put(key, avatar.body, avatarMimes[avatar.ext]);
    db = await pool.connect();
    await db.query('begin');
    await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))', ['user:' + userId]);
    if (key) previous = (await db.query<AvatarRecord>(
      'select avatar_path,avatar_provider,avatar_location from user_profiles where user_id=$1', [userId])).rows[0];
    if (notifyChatOpening && input.gender) {
      const prior = (await db.query<{ gender: string | null }>('select gender from user_profiles where user_id=$1',[userId])).rows[0];
      firstGender = prior?.gender === null;
    }
    const updated = await db.query<Pick<ClientAccount, 'nickname' | 'gender' | 'avatarUrl'>>(`
      update user_profiles p set nickname=$2,gender=coalesce($6,p.gender),avatar_path=coalesce($3,p.avatar_path),
        avatar_provider=coalesce($4,p.avatar_provider),avatar_location=coalesce($5,p.avatar_location),updated_at=now()
      where p.user_id=$1 returning p.nickname,p.gender,${clientAvatarUrlSql}
    `, [userId,input.nickname,key,key ? storage.active.provider : null,key ? storage.active.location : null,input.gender ?? null]);
    if (updated.rowCount !== 1) throw new Error('Invalid user profile state');
    const account = await db.query("update users set version=coalesce(version,1)+1,updated_at=now() where id=$1 and status='active'", [userId]);
    if (account.rowCount !== 1) throw new Error('Inactive user');
    const scheduled = firstGender && await scheduleOnboardingFirst(db,userId);
    commitStarted = true;
    await db.query('commit');
    if (scheduled) notifyChatOpening?.();
    const adapter = storage.adapters.get(previous?.avatar_provider ?? '');
    if (previous?.avatar_path?.startsWith(`avatars/${userId}/`) && adapter && adapter.location === previous.avatar_location) {
      void adapter.remove(previous.avatar_path).catch(() => undefined);
    }
    return updated.rows[0]!;
  } catch (error) {
    await db?.query('rollback').catch(() => undefined);
    // 提交结果未知时，新对象可能已被引用，保留供后续维护。
    if (key && !commitStarted) void storage.active.remove(key).catch(() => undefined);
    throw error;
  } finally { db?.release(); }
}

// 注册本人资料保存及头像读取接口。
export function registerClientProfile(app: FastifyInstance, pool: pg.Pool, storage: Registry,
  rateLimit: (key: string, limit: number, seconds: number) => Promise<boolean>, notifyChatOpening?: () => void) {
  app.register(multipart, { limits: { fileSize: imageLimit + 1, files: 1, fields: 2, fieldSize: 256, parts: 4 } });

  app.post('/', { bodyLimit: imageLimit + 4096 }, async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    if (!isClientWriteOriginAllowed(request)) return reply.code(403).send(clientError(request,'invalidOrigin'));
    const account = await readClientAccount(pool, request);
    if (!account) return reply.code(401).send(clientError(request,'signInRequired'));
    if (!await rateLimit('profile:update:' + account.id, 20, 3600)) return reply.code(429).send(clientError(request,'profileEditLimited'));
    const input = await readProfileEdit(request);
    if (!input) return reply.code(400).send(clientError(request,'invalidProfileEdit'));
    const saved = await saveProfileEdit(pool, storage, account.id, input,notifyChatOpening);
    return { data: { ...account, ...saved } };
  });

  app.get('/avatar/:file', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store').header('X-Content-Type-Options', 'nosniff');
    const path = avatarPath.safeParse(request.params);
    if (!path.success) return reply.code(404).send();
    const account = await readClientAccount(pool, request);
    if (!account || account.avatarUrl !== '/api/v1/account/profile/avatar/' + path.data.file) return reply.code(404).send();
    const key = `avatars/${account.id}/${path.data.file}`;
    const {rows} = await pool.query<AvatarRecord>(
      'select avatar_provider,avatar_location from user_profiles where user_id=$1 and avatar_path=$2', [account.id,key]);
    if (rows.length !== 1) return reply.code(404).send();
    const row = rows[0]!;
    const adapter = storage.adapters.get(row.avatar_provider ?? '');
    if (!adapter || adapter.location !== row.avatar_location) return reply.code(404).send();
    try {
      const file = await adapter.read(key);
      const ext = extension.parse(path.data.file.split('.').at(-1));
      return file.url ? reply.redirect(file.url) : reply.type(avatarMimes[ext]).send(file.body);
    } catch { return reply.code(404).send(); }
  });
}
