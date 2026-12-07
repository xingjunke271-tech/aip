import { sessionCookieSecurity } from '../../infrastructure/session-cookie.js';
import { clientError } from '../../locales/client-errors.js';
import { createHash, randomBytes, randomUUID, scrypt as derive, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { grantStarterAssets } from '../chat/assets/chat-assets.js';
import { grantStarterChatAllowance } from '../commerce/commerce-account.js';
import type { ClientAccount } from '@aip/contracts';
import { clientTokenLifetime, signClientJwt, verifyClientJwt } from './client-jwt.js';
import { scheduleOnboardingFirst } from '../chat/outreach/chat-opening.js';

type RateLimit = (key: string, limit: number, seconds: number) => Promise<boolean>;
const scrypt = promisify(derive);
const cookie = 'aip_client_session';
const refreshCookie = 'aip_client_refresh';
const refreshLifetime = 365 * 24 * 60 * 60;
const email = z.email().max(254).transform(value => value.toLowerCase());
const languageSchema=z.enum(['zh-CN','zh-TW','en','ja','ko']);
const credentials = z.object({ email, password: z.string().min(1).max(128) }).strict();
const timezone = z.string().max(80).regex(/^[A-Za-z][A-Za-z0-9_+\/-]*$/).transform((value,ctx)=>{
  try { return new Intl.DateTimeFormat('en',{timeZone:value}).resolvedOptions().timeZone; }
  catch { ctx.addIssue({ code:'custom',message:'Invalid time zone' }); return z.NEVER; }
});
const newPassword = z.string().min(8).max(128).refine(value => /[a-z]/i.test(value) && /[0-9]/.test(value));
const registration = credentials.extend({
  password: newPassword,
  adult: z.literal(true),
  timezone: timezone.optional(),
});
const passwordChange = z.object({ currentPassword: credentials.shape.password, newPassword }).strict()
  .refine(value => value.currentPassword !== value.newPassword);
const profile = z.object({ nickname: z.string().trim().min(1).max(20), gender: z.enum(['男', '女']) }).strict();
export const clientAvatarUrlSql = `case when p.avatar_provider is not null and p.avatar_path is not null
  then '/api/v1/account/profile/avatar/' || split_part(p.avatar_path,'/',3) end as "avatarUrl"`;
const accountColumns = `u.id,u.email,p.nickname,p.gender,(select language from user_preferences where user_id=u.id limit 1) as language,
  coalesce(u.version,1) as "languageRevision",(u.email_verified_at is not null) as "emailVerified",${clientAvatarUrlSql}`;
const sessionLookupSql = 's.token_hash=$1 and ($2::uuid is null or s.user_id=$2) and ($3::uuid is null or s.id=$3)';
const activeSessionSql = sessionLookupSql + ' and s.revoked_at is null and s.expires_at>now()';
const validPasswordSql = `(s.password_fingerprint is null and s.refresh_token_hash is null
  or s.password_fingerprint=encode(sha256(convert_to(u.password_hash,'UTF8')),'hex'))`;
const activeUserSession = `where ${activeSessionSql} and u.status='active' and ${validPasswordSql} limit 2`;
const activeAccountBySession = `select ${accountColumns} from user_sessions s join users u on u.id=s.user_id
  join user_profiles p on p.user_id=u.id ${activeUserSession}`;
const activePasswordBySession = `select u.id,u.password_hash from user_sessions s join users u on u.id=s.user_id ${activeUserSession}`;
type ClientPassword = { id: string; password_hash: string | null };

// 在持有账号事务锁时保存偏好，返回用于多端同步的账号版本。
async function writeLanguagePreference(db:pg.PoolClient,userId:string,language:z.infer<typeof languageSchema>) {
  const changed=await db.query('update user_preferences set language=$2,updated_at=now() where user_id=$1',[userId,language]);
  if(!changed.rowCount)await db.query('insert into user_preferences(user_id,language) values($1,$2)',[userId,language]);
  const {rows:[saved]}=await db.query<{version:number}>('update users set version=coalesce(version,1)+1 where id=$1 returning version',[userId]);
  if(!saved)throw new Error('账号不存在');
  return {language,languageRevision:saved.version};
}

// 校验客户端会话并读取当前有效账号。
export async function readClientAccount(pool: pg.Pool, request: FastifyRequest) {
  const lookup = await readSessionLookup(request);
  if (!lookup) return null;
  const { rows } = await pool.query<ClientAccount>(activeAccountBySession, lookup);
  return rows.length === 1 ? rows[0] : null;
}

// 拒绝使用客户端会话的跨站写入请求。
export function isClientWriteOriginAllowed(request: FastifyRequest) {
  const origin = request.headers.origin;
  const host = request.headers.host;
  return request.headers['sec-fetch-site'] !== 'cross-site'
    && (!origin || (!!host && (origin === 'https://' + host || origin === 'http://' + host)));
}

// 仅保存会话令牌的摘要。
function digest(value: string) { return createHash('sha256').update(value).digest('hex'); }

// 用独立随机盐生成客户端密码散列。
async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  const key = await scrypt(password, salt, 64) as Buffer;
  return salt + ':' + key.toString('hex');
}

// 使用恒定时间比较密码散列，登录账号不存在时也执行派生。
async function matchesPassword(password: string, saved: string) {
  const [salt, hash] = saved.split(':');
  const expected = Buffer.from(hash ?? '', 'hex');
  const actual = await scrypt(password, salt || 'unknown-account', 64) as Buffer;
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
// 读取客户端专属会话 Cookie。
function sessionToken(request: FastifyRequest, name = cookie) {
  const token = request.headers.cookie?.split(';').map(value => value.trim()).find(value => value.startsWith(name + '='))?.slice(name.length + 1);
  return token && token.length <= 1024 ? token : null;
}

// 续签凭据仅在认证路径下接收。
function readRefreshToken(request: FastifyRequest) {
  const token = sessionToken(request,refreshCookie);
  return token && /^[a-f0-9]{64}$/.test(token) ? token : null;
}

// 先验证 JWT，再按声明和摘要查询会话。存量随机票据沿用原到期时间。
async function readSessionLookup(request: FastifyRequest): Promise<[hash:string,userId:string|null,sessionId:string|null] | null> {
  const token = sessionToken(request);
  if (!token) return null;
  if (/^[a-f0-9]{64}$/.test(token)) return [digest(token),null,null];
  const claims = await verifyClientJwt(request.server.clientJwtKey,token);
  return claims ? [digest(claims.jti),claims.sub,claims.jti] : null;
}

// 设置或清除客户端 HttpOnly 会话。
function sessionCookie(reply: FastifyReply, token = '', refresh?: string) {
  const secure = sessionCookieSecurity(reply.request);
  const cookies = [cookie + '=' + token + '; HttpOnly; SameSite=Strict; Path=/api/v1; Max-Age=' + (token ? clientTokenLifetime : 0) + secure];
  if (refresh !== undefined) cookies.push(refreshCookie + '=' + refresh + '; HttpOnly; SameSite=Strict; Path=/api/v1/auth; Max-Age=' + (refresh ? refreshLifetime : 0) + secure);
  reply.header('Set-Cookie',cookies);
}
// 签发客户端 JWT，并保存用于撤销的会话记录。
async function issueSession(client: pg.PoolClient, userId: string, passwordHash: string, key: Uint8Array) {
  const id = randomUUID();
  const refresh = randomBytes(32).toString('hex');
  const token = await signClientJwt(key,userId,id,Math.floor(Date.now()/1000));
  await client.query(`insert into user_sessions (id,user_id,token_hash,refresh_token_hash,password_fingerprint,expires_at)
    values ($1,$2,$3,$4,$5,now()+$6::int*interval '1 second')`,[id,userId,digest(id),digest(refresh),digest(passwordHash),refreshLifetime]);
  return {token,refresh};
}
// 注册客户端账号、会话、修改密码和首次资料完善接口。
export function registerClientAuth(app: FastifyInstance, pool: pg.Pool, rateLimit: RateLimit,
  notifyChatOpening?: () => void, notifyClientAccount?: (userId:string)=>void) {
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (request.method !== 'GET' && !isClientWriteOriginAllowed(request)) {
      return reply.code(403).send(clientError(request, 'invalidOrigin'));
    }
  });

  app.post('/register', { bodyLimit: 4096 }, async (request, reply) => {
    const parsed = registration.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send(clientError(request, 'registerInvalid'));
    if (!await rateLimit('register:ip:' + digest(request.ip), 10, 3600)) return reply.code(429).send(clientError(request, 'registerLimited'));
    const input = parsed.data;
    const passwordHash = await hashPassword(input.password);
    const id = randomUUID();
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query('select pg_advisory_xact_lock(hashtextextended($1,0))', ['user-email:' + input.email]);
      const duplicate = await client.query('select id from users where email=$1 limit 1', [input.email]);
      if (duplicate.rows.length) {
        await client.query('rollback');
        return reply.code(409).send(clientError(request, 'duplicateEmail'));
      }
      await client.query("insert into users (id,email,password_hash,status,last_login_at) values ($1,$2,$3,'active',now())", [id,input.email,passwordHash]);
      await client.query('insert into user_profiles (user_id) values ($1)', [id]);
      await client.query(`
        insert into user_preferences (user_id,timezone,timezone_set_at,language)
        values ($1,$2,case when $2::text is null then null else now() end,$3)
      `, [id,input.timezone??null,languageSchema.safeParse(request.headers.language).data??'zh-CN']);
      await grantStarterAssets(client,id);
      await grantStarterChatAllowance(client,id);
      const {token,refresh} = await issueSession(client,id,passwordHash,app.clientJwtKey);
      await client.query('commit');
      sessionCookie(reply,token,refresh);
      const data: ClientAccount = { id, email: input.email, nickname: null, avatarUrl: null, gender: null, emailVerified: false,
        language:languageSchema.safeParse(request.headers.language).data??'zh-CN',languageRevision:1 };
      return reply.code(201).send({ data });
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally { client.release(); }
  });

  app.post('/login', { bodyLimit: 4096 }, async (request, reply) => {
    const parsed = credentials.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send(clientError(request, 'loginInvalid'));
    const { email: address, password } = parsed.data;
    if (!await rateLimit('login:ip:' + digest(request.ip), 30, 60) || !await rateLimit('login:email:' + digest(address), 10, 60)) {
      return reply.code(429).send(clientError(request, 'loginLimited'));
    }
    const result = await pool.query('select ' + accountColumns + ',u.status,u.password_hash from users u join user_profiles p on p.user_id=u.id where u.email=$1 limit 2', [address]);
    const row = result.rows.length === 1 ? result.rows[0] : undefined;
    if (!await matchesPassword(password, String(row?.password_hash ?? '')) || !row) {
      return reply.code(401).send(clientError(request, 'invalidCredentials'));
    }
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query('select pg_advisory_xact_lock(hashtextextended($1,0))', ['user:' + row.id]);
      const updated = await client.query<Pick<ClientAccount,'language'|'languageRevision'>>(`
        update users set last_login_at=now() where id=$1 and status='active' and password_hash=$2
        returning (select language from user_preferences where user_id=$1 limit 1) as language,coalesce(version,1) as "languageRevision"
      `,[row.id,row.password_hash]);
      if (updated.rows.length !== 1) {
        await client.query('rollback');
        return reply.code(403).send(clientError(request, 'accountUnavailable'));
      }
      const saved = updated.rows[0]!;
      const preference = saved.language ? saved : await writeLanguagePreference(client,row.id,languageSchema.safeParse(request.headers.language).data??'zh-CN');
      const {token,refresh} = await issueSession(client,row.id,row.password_hash,app.clientJwtKey);
      await client.query('commit');
      if(!saved.language)notifyClientAccount?.(row.id);
      sessionCookie(reply,token,refresh);
      const data: ClientAccount = { id: row.id, email: row.email, nickname: row.nickname, avatarUrl: row.avatarUrl ?? null,
        gender: row.gender, emailVerified: row.emailVerified,...preference };
      return { data };
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally { client.release(); }
  });

  app.get('/me', async (request, reply) => {
    const account = await readClientAccount(pool, request);
    if (account) return { data: account };
    if (sessionToken(request) && !readRefreshToken(request)) sessionCookie(reply);
    return reply.code(401).send(clientError(request, 'signInRequired'));
  });

  app.post('/refresh', async (request, reply) => {
    const refresh = readRefreshToken(request);
    if (!refresh) return reply.code(401).send(clientError(request,'sessionExpired'));
    const {rows} = await pool.query<ClientAccount & {sessionId:string}>(`
      update user_sessions s set expires_at=now()+$2::int*interval '1 second'
      from users u join user_profiles p on p.user_id=u.id
      where s.refresh_token_hash=$1 and s.user_id=u.id and s.revoked_at is null and s.expires_at>now()
        and u.status='active' and ${validPasswordSql}
      returning ${accountColumns},s.id as "sessionId"`,[digest(refresh),refreshLifetime]);
    if (rows.length !== 1) {
      sessionCookie(reply,'','');
      return reply.code(401).send(clientError(request,'sessionExpired'));
    }
    const {sessionId,...account} = rows[0]!;
    const token = await signClientJwt(app.clientJwtKey,account.id,sessionId,Math.floor(Date.now()/1000));
    sessionCookie(reply,token,refresh);
    return {data:account};
  });

  app.post('/profile', { bodyLimit: 2048 }, async (request, reply) => {
    const lookup = await readSessionLookup(request);
    if (!lookup) return reply.code(401).send(clientError(request, 'signInRequired'));
    const parsed = profile.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send(clientError(request, 'invalidProfile'));
    const { rows } = await pool.query<{ user_id: string }>(`select s.user_id from user_sessions s where ${activeSessionSql} limit 2`,lookup);
    if (rows.length !== 1 || !rows[0]?.user_id) return reply.code(401).send(clientError(request, 'sessionExpired'));
    const userId = rows[0].user_id;
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query('select pg_advisory_xact_lock(hashtextextended($1,0))', ['user:' + userId]);
      const accounts = await client.query<ClientAccount>(activeAccountBySession,lookup);
      const account = accounts.rows[0];
      if (accounts.rows.length !== 1 || !account || account.id !== userId) {
        await client.query('rollback');
        return reply.code(401).send(clientError(request, 'sessionExpired'));
      }
      if (account.nickname?.trim() && account.gender) {
        await client.query('commit');
        return { data: account };
      }
      const { nickname, gender } = parsed.data;
      const updated = await client.query('update user_profiles set nickname=$2,gender=$3,updated_at=now() where user_id=$1 returning user_id', [userId, nickname, gender]);
      if (updated.rowCount !== 1) throw new Error('Invalid user profile state');
      await client.query('update users set version=coalesce(version,1)+1,updated_at=now() where id=$1', [userId]);
      const scheduled = notifyChatOpening && !account.gender && await scheduleOnboardingFirst(client,userId);
      await client.query('commit');
      if (scheduled) notifyChatOpening?.();
      return { data: { ...account, nickname, gender } };
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally { client.release(); }
  });

  // 保存当前账号唯一的界面与聊天语言，不修改固定时区或会话资格。
  app.post('/language',{bodyLimit:256},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    if(!isClientWriteOriginAllowed(request))return reply.code(403).send(clientError(request,'invalidOrigin'));
    const account=await readClientAccount(pool,request);
    if(!account)return reply.code(401).send(clientError(request,'signInRequired'));
    const input=z.object({language:languageSchema}).strict().safeParse(request.body);
    if(!input.success)return reply.code(400).send(clientError(request,'invalidRequest'));
    if(!await rateLimit('language:'+account.id,30,60))return reply.code(429).send(clientError(request,'profileEditLimited'));
    const db=await pool.connect();
    try{
      await db.query('begin');
      await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['user:'+account.id]);
      const preference=await writeLanguagePreference(db,account.id,input.data.language);
      await db.query('commit');
      notifyClientAccount?.(account.id);
      return {data:preference};
    }catch(error){await db.query('rollback');throw error;}finally{db.release();}
  });

  app.post('/password', { bodyLimit: 4096 }, async (request, reply) => {
    const lookup = await readSessionLookup(request);
    if (!lookup) return reply.code(401).send(clientError(request, 'signInRequired'));
    const parsed = passwordChange.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send(clientError(request, 'passwordChangeInvalid'));

    const { rows } = await pool.query<ClientPassword>(activePasswordBySession, lookup);
    const account = rows.length === 1 ? rows[0] : undefined;
    if (!account) return reply.code(401).send(clientError(request, 'sessionExpired'));
    if (!await rateLimit('password:user:' + account.id, 5, 60)) {
      return reply.code(429).send(clientError(request, 'passwordChangeLimited'));
    }
    const { currentPassword, newPassword: replacement } = parsed.data;
    if (!await matchesPassword(currentPassword, account.password_hash ?? '')) {
      return reply.code(400).send(clientError(request, 'currentPasswordInvalid'));
    }
    const replacementHash = await hashPassword(replacement);
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query('select pg_advisory_xact_lock(hashtextextended($1,0))', ['user:' + account.id]);
      const { rows: current } = await client.query<ClientPassword>(activePasswordBySession, lookup);
      if (current.length !== 1 || current[0]?.id !== account.id || current[0]?.password_hash !== account.password_hash) {
        await client.query('rollback');
        return reply.code(401).send(clientError(request, 'sessionExpired'));
      }
      const updated = await client.query('update users set password_hash=$2,version=coalesce(version,1)+1,updated_at=now() where id=$1 returning id', [account.id, replacementHash]);
      if (updated.rowCount !== 1) throw new Error('Invalid user password state');
      await client.query('update user_sessions set revoked_at=now() where user_id=$1 and revoked_at is null', [account.id]);
      const { token, refresh } = await issueSession(client, account.id, replacementHash, app.clientJwtKey);
      await client.query('commit');
      sessionCookie(reply, token, refresh);
      return { data: true };
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally { client.release(); }
  });

  app.post('/logout', async (request, reply) => {
    const lookup = await readSessionLookup(request);
    const refresh = readRefreshToken(request);
    if (lookup || refresh) await pool.query(`update user_sessions s set revoked_at=now()
      where s.revoked_at is null and ((${sessionLookupSql}) or s.refresh_token_hash=$4)`,
      [...(lookup??[null,null,null]),refresh?digest(refresh):null]);
    sessionCookie(reply,'','');
    return { data: true };
  });
}
