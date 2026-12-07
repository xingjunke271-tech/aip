import { clientError } from '../../locales/client-errors.js';
import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import multipart from '@fastify/multipart';
import { fileTypeFromBuffer } from 'file-type';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { isClientWriteOriginAllowed, readClientAccount } from '../user-management/client-auth.routes.js';
import { feedbackImageTypes, listFeedbackAttachments, sendFeedbackAttachment } from './feedback-attachments.js';

type RateLimit = (key: string, limit: number, seconds: number) => Promise<boolean>;
const imageLimit = 2 * 1024 * 1024;
const listSize = 20;
const messageSize = 30;
const identifier = z.object({ id: z.uuid().toLowerCase() }).strict();
const size = z.object({ width: z.number().int().min(0).max(16384), height: z.number().int().min(0).max(16384) }).strict();
const diagnostics = z.object({
  platform: z.string().max(80).optional(),
  device: z.enum(['desktop', 'tablet', 'mobile']).optional(),
  screen: size.optional(),
  viewport: size.optional(),
  pixelRatio: z.number().positive().max(20).optional(),
  language: z.string().max(35).optional(),
  timezone: z.string().max(80).optional(),
}).strict();
const submission = z.object({
  title: z.string().trim().min(1).max(100).optional(),
  category: z.enum(['bug', 'account', 'billing', 'suggestion', 'other']),
  content: z.string().trim().min(1).max(4000),
  contact: z.string().trim().max(160).optional(),
  diagnostics: diagnostics.optional(),
}).strict();
const summary = 'f.id,f.title,f.category,f.status,f.created_at as "createdAt",f.updated_at as "updatedAt"';

// 解析反馈字段和经过文件格式校验的截图。
async function readSubmission(request: FastifyRequest) {
  let details: unknown;
  const images: { content: Buffer; type: string }[] = [];
  try {
    for await (const part of request.parts()) {
      if (part.type === 'field') {
        if (part.fieldname !== 'details' || part.valueTruncated || typeof part.value !== 'string') return null;
        details = JSON.parse(part.value);
      } else {
        const content = await part.toBuffer();
        if (part.fieldname !== 'image' || images.length >= 3 || content.length > imageLimit) return null;
        const type = (await fileTypeFromBuffer(content).catch(() => undefined))?.mime;
        if (!type || !feedbackImageTypes.has(type)) return null;
        images.push({ content, type });
      }
    }
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof Error && 'statusCode' in error) return null;
    throw error;
  }
  const parsed = submission.safeParse(details);
  return parsed.success ? { details: parsed.data, images } : null;
}

// 将反馈正文和附件一起提交，写入失败时统一回滚。
async function insertFeedback(pool: pg.Pool, userId: string, input: NonNullable<Awaited<ReturnType<typeof readSubmission>>>, request: FastifyRequest) {
  const id = randomUUID();
  const { category, content, contact, diagnostics } = input.details;
  // 旧客户端仍可提交标题，新客户端用正文摘要供列表和后台识别。
  const title = input.details.title ?? Array.from(content.replace(/\s+/gu, ' ')).slice(0, 60).join('');
  const deviceInfo = { ...diagnostics, userAgent: request.headers['user-agent']?.slice(0, 1024) };
  const ip = request.ip.replace(/%.*$/, '').replace(/^::ffff:(?=\d)/i, '');
  const submittedIp = isIP(ip) ? ip : null;
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query(
      'insert into feedback (id,user_id,title,category,content,contact,diagnostics,submitted_ip) values ($1,$2,$3,$4,$5,$6,$7,$8)',
      [id, userId, title, category, content, contact || null, deviceInfo, submittedIp],
    );
    for (const [position, image] of input.images.entries()) {
      await client.query('insert into feedback_attachments (id,feedback_id,content_type,content,position) values ($1,$2,$3,$4,$5)',
        [randomUUID(), id, image.type, image.content, position]);
    }
    await client.query('commit');
    return id;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

// 和后台共用反馈事务锁，只允许向未结束的本人反馈留言。
async function replyToFeedback(pool: pg.Pool, id: string, userId: string, content: string) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('select pg_advisory_xact_lock(hashtextextended($1,0))', ['feedback:' + id]);
    const updated = await client.query(
      "update feedback set updated_at=clock_timestamp(),version=coalesce(version,1)+1 " +
      "where id=$1 and user_id=$2 and status in ('pending','processing') returning status,updated_at as \"updatedAt\"", [id, userId],
    );
    if (updated.rowCount !== 1) {
      const owned = await client.query('select id from feedback where id=$1 and user_id=$2 limit 1', [id, userId]);
      await client.query('rollback');
      return owned.rows.length ? 'finished' as const : null;
    }
    const entry = await client.query(
      'insert into feedback_entries (id,feedback_id,kind,content) values ($1,$2,$3,$4) returning id,kind,content,created_at as "createdAt"',
      [randomUUID(), id, 'user', content],
    );
    await client.query('commit');
    return { data: entry.rows[0], status: updated.rows[0].status, updatedAt: updated.rows[0].updatedAt };
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

// 注册客户端反馈提交、历史、图片和留言接口。
export function registerClientFeedback(app: FastifyInstance, pool: pg.Pool, rateLimit: RateLimit) {
  const accounts = new WeakMap<FastifyRequest, string>();
  app.register(multipart, { limits: { fileSize: imageLimit + 1, files: 3, fields: 1, fieldSize: 24 * 1024, parts: 5 } });
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (request.method === 'POST' && !isClientWriteOriginAllowed(request)) {
      return reply.code(403).send(clientError(request, 'invalidOrigin'));
    }
    const account = await readClientAccount(pool, request);
    if (!account) return reply.code(401).send(clientError(request, 'signInRequired'));
    accounts.set(request, account.id);
  });

  app.get('/', async (request, reply) => {
    const parsed = z.object({ page: z.coerce.number().int().min(1).max(10000).default(1) }).strict().safeParse(request.query);
    if (!parsed.success) return reply.code(400).send(clientError(request, 'invalidPage'));
    const page = parsed.data.page;
    const { rows } = await pool.query('select ' + summary +
      ' from feedback f where f.user_id=$1 order by f.created_at desc,f.id desc limit $2 offset $3',
    [accounts.get(request), listSize + 1, (page - 1) * listSize]);
    return { data: rows.slice(0, listSize), nextPage: rows.length > listSize ? page + 1 : null };
  });

  app.post('/', async (request, reply) => {
    if (!request.isMultipart()) return reply.code(400).send(clientError(request, 'feedbackFormRequired'));
    const userId = accounts.get(request)!;
    if (!await rateLimit('feedback:create:' + userId, 5, 3600)) {
      return reply.code(429).send(clientError(request, 'feedbackLimited'));
    }
    const input = await readSubmission(request);
    if (!input) return reply.code(400).send(clientError(request, 'invalidFeedback'));
    const id = await insertFeedback(pool, userId, input, request);
    return reply.code(201).send({ data: { id } });
  });

  app.get('/:id', async (request, reply) => {
    const parsed = identifier.safeParse(request.params);
    const query = z.object({ before: z.uuid().optional() }).strict().safeParse(request.query);
    if (!parsed.success || !query.success) return reply.code(400).send(clientError(request, 'invalidFeedbackQuery'));
    const { id } = parsed.data;
    const { rows } = await pool.query('select ' + summary + ',f.content,f.contact from feedback f where f.id=$1 and f.user_id=$2',
      [id, accounts.get(request)]);
    if (rows.length !== 1) return reply.code(404).send(clientError(request, 'feedbackMissing'));
    const [messages, attachments] = await Promise.all([
      pool.query(
        'select e.id,e.kind,e.content,e.created_at as "createdAt" from feedback_entries e where e.feedback_id=$1 ' +
        "and e.kind in ('user','reply') and ($2::uuid is null or (e.created_at,e.id) < " +
        "(select a.created_at,a.id from feedback_entries a where a.feedback_id=$1 and a.id=$2 and a.kind in ('user','reply') limit 1)) " +
        'order by e.created_at desc,e.id desc limit $3', [id, query.data.before ?? null, messageSize + 1]),
      listFeedbackAttachments(pool, id),
    ]);
    const entries = messages.rows.slice(0, messageSize).reverse();
    return { data: { ...rows[0], attachments, entries, nextMessageCursor: messages.rows.length > messageSize ? entries[0].id : null } };
  });

  app.get('/:id/attachments/:attachmentId', async (request, reply) =>
    sendFeedbackAttachment(pool, reply, request.params, accounts.get(request)!));

  app.post('/:id/replies', { bodyLimit: 24576 }, async (request, reply) => {
    const parsed = identifier.safeParse(request.params);
    const input = z.object({ content: z.string().trim().min(1).max(4000) }).strict().safeParse(request.body);
    if (!parsed.success || !input.success) return reply.code(400).send(clientError(request, 'invalidReply'));
    const userId = accounts.get(request)!;
    if (!await rateLimit('feedback:reply:' + userId, 30, 600)) {
      return reply.code(429).send(clientError(request, 'replyLimited'));
    }
    const entry = await replyToFeedback(pool, parsed.data.id, userId, input.data.content);
    if (!entry) return reply.code(404).send(clientError(request, 'feedbackMissing'));
    if (entry === 'finished') return reply.code(409).send(clientError(request, 'feedbackFinished'));
    return reply.code(201).send(entry);
  });
}
