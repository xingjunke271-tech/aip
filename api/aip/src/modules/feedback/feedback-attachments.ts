import type { FastifyReply } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';

export const feedbackImageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const feedbackAttachmentParams = z.object({ id: z.uuid(), attachmentId: z.uuid() }).strict();

// 读取指定反馈的截图标识，避免在详情查询中加载文件正文。
export async function listFeedbackAttachments(pool: pg.Pool, feedbackId: string) {
  const { rows } = await pool.query<{ id: string }>(
    'select id from feedback_attachments where feedback_id=$1 order by position', [feedbackId],
  );
  return rows;
}

// 通过已鉴权的反馈接口返回图片，客户端请求同时校验反馈归属。
export async function sendFeedbackAttachment(
  pool: pg.Pool, reply: FastifyReply, params: unknown, userId?: string,
) {
  const parsed = feedbackAttachmentParams.safeParse(params);
  if (!parsed.success) return reply.code(400).send({ error: { message: '图片标识无效' } });
  const { id, attachmentId } = parsed.data;
  const { rows } = await pool.query<{ content_type: string; content: Buffer }>(
    'select a.content_type,a.content from feedback_attachments a join feedback f on f.id=a.feedback_id ' +
    'where a.feedback_id=$1 and a.id=$2' + (userId === undefined ? '' : ' and f.user_id=$3') + ' limit 2',
    userId === undefined ? [id, attachmentId] : [id, attachmentId, userId],
  );
  const image = rows[0];
  if (rows.length !== 1 || !image?.content || !feedbackImageTypes.has(image.content_type)) {
    return reply.code(404).send({ error: { message: '图片不存在' } });
  }
  return reply.header('Cache-Control', 'private, no-store')
    .header('X-Content-Type-Options', 'nosniff').type(image.content_type).send(image.content);
}
