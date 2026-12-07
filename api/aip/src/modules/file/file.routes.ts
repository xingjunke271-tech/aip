import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { fileTypeFromBuffer } from 'file-type';
import { z } from 'zod';
import type { createStorageRegistry } from './storage.js';
import { fileResourcePath, materialObjectKey } from './storage.js';
import { readStoredChatPhoto } from '../chat/photos/chat-photos.js';

const allowed = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'video/mp4']);
const imageUploadLimit = 2 * 1024 * 1024;
const mediaMetadataSchema = z.object({ width: z.number().int().positive().max(2147483647).nullable(), height: z.number().int().positive().max(2147483647).nullable(), durationMs: z.number().int().positive().max(2147483647).nullable() }).strict();
const paramsSchema = z.object({ id: z.uuid() });
const listSchema = z.object({
  type: z.enum(['', 'image', 'video', 'audio']).default(''),
  keyword: z.string().trim().max(100).default(''), tag: z.string().trim().max(20).default(''),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(12),
  includeChatPhotos: z.literal('1').optional(),
}).strict();
const tagsSchema = z.object({ version: z.number().int().min(1), tags: z.array(z.string().trim().min(1).max(20)).max(10).transform(tags => [...new Set(tags)]) }).strict();

// 在已鉴权的后台作用域注册资源分页、标签、上传与读取接口。
export function registerFileRoutes(app: FastifyInstance, pool: pg.Pool, registry: ReturnType<typeof createStorageRegistry>) {
  app.get('/files', { config: { permission: 'file.upload' } }, async (request, reply) => {
    const parsed = listSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: { code: 'RESOURCE_INPUT_INVALID', message: '资源筛选参数无效' } });
    const { type, keyword, tag, page, pageSize, includeChatPhotos } = parsed.data;
    const admin = (request as typeof request & { admin: { id: string } }).admin;
    const scope = includeChatPhotos ? "((owner_admin_id=$1 and status='ready') or status='chat-private')" : "owner_admin_id=$1 and status='ready'";
    const where = `where ${scope} and deleted_at is null and ($2='' or mime_type like $2 || '/%') and ($3='' or strpos(lower(original_name),lower($3))>0) and ($4='' or tags @> jsonb_build_array($4::text))`;
    const values = [admin.id, type, keyword, tag];
    const rows = await pool.query(`select id,status,provider,object_key,poster_key,original_name,mime_type,size,width,height,duration_ms,tags,version,created_at from uploaded_files ${where} order by created_at desc,id desc limit $5 offset $6`, [...values, pageSize, (page - 1) * pageSize]);
    const count = await pool.query(`select count(*)::int as total from uploaded_files ${where}`, values);
    reply.header('Cache-Control', 'private, no-store');
    return { data: rows.rows.map(file => ({
      id:file.id,
      path:file.status==='chat-private'?`/api/admin/v1/files/${file.id}/content`:fileResourcePath(file),
      ...(file.status==='chat-private'?{privateChat:true}:{}),
      posterPath:file.status==='chat-private'||!file.poster_key?null:fileResourcePath({...file,object_key:file.poster_key},`/api/admin/v1/files/${file.id}/poster`),
      name:file.original_name,mimeType:file.mime_type,size:file.size,width:file.width,height:file.height,
      durationMs:file.duration_ms,tags:file.tags??[],version:file.version??1,createdAt:new Date(file.created_at).toISOString(),
    })), pagination: { page, pageSize, total: count.rows[0].total } };
  });
  app.post('/files/:id/delete', { config: { permission: 'file.upload' } }, async (request, reply) => {
    const params=paramsSchema.safeParse(request.params);
    const parsed=z.object({version:z.number().int().min(1)}).strict().safeParse(request.body);
    if(!params.success||!parsed.success)return reply.code(400).send({error:{code:'RESOURCE_INPUT_INVALID',message:'素材标识或版本无效'}});
    const ownerId=(request as typeof request & {admin:{id:string}}).admin.id;
    // 原子标记删除，不移除存储对象，保留已存在的业务引用。
    const result=await pool.query("update uploaded_files set deleted_at=now(),version=coalesce(version,1)+1 where id=$1 and owner_admin_id=$2 and status='ready' and deleted_at is null and coalesce(version,1)=$3 returning id",[params.data.id,ownerId,parsed.data.version]);
    if(result.rows.length!==1)return reply.code(409).send({error:{code:'RESOURCE_CONFLICT',message:'素材已变更、已删除或无权操作，请刷新后重试'}});
    return {data:{id:params.data.id,deleted:true}};
  });
  app.post('/files/:id/tags', { config: { permission: 'file.upload' } }, async (request, reply) => {
    const params = paramsSchema.safeParse(request.params);
    const parsed = tagsSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: { code: 'RESOURCE_INPUT_INVALID', message: '每个资源最多 10 个标签，每个标签 1–20 字' } });
    const ownerId = (request as typeof request & { admin: { id: string } }).admin.id;
    const result = await pool.query("update uploaded_files set tags=$1::jsonb,version=coalesce(version,1)+1 where id=$2 and owner_admin_id=$3 and status='ready' and deleted_at is null and coalesce(version,1)=$4 returning tags,version", [JSON.stringify(parsed.data.tags), params.data.id, ownerId, parsed.data.version]);
    if (result.rows.length !== 1) return reply.code(409).send({ error: { code: 'RESOURCE_CONFLICT', message: '资源已变更或不可编辑，请刷新后重试' } });
    return { data: result.rows[0] };
  });
  app.post('/files/commit', {config:{permission:'file.upload'}},async(request,reply)=>{
    const parsed=z.object({ids:z.array(z.uuid()).min(1).max(20).refine(ids=>new Set(ids).size===ids.length)}).strict().safeParse(request.body);
    if(!parsed.success)return reply.code(400).send({error:{code:'RESOURCE_INPUT_INVALID',message:'请选择 1–20 个不重复的暂存素材'}});
    const ownerId=(request as typeof request & {admin:{id:string}}).admin.id;
    // 同一语句锁定整批本人素材后提交，任一素材无效则整批不变；重复提交可安全返回。
    const result=await pool.query("with selected as materialized (select id from uploaded_files where id=any($1::uuid[]) and owner_admin_id=$2 and status in ('draft','ready') and deleted_at is null order by id for update) update uploaded_files set version=case when status='draft' then coalesce(version,1)+1 else version end,status='ready' where id in (select id from selected) and (select count(*) from selected)=$3 returning id",[parsed.data.ids,ownerId,parsed.data.ids.length]);
    if(result.rows.length!==parsed.data.ids.length)return reply.code(409).send({error:{code:'RESOURCE_CONFLICT',message:'暂存素材已变更或无权提交，请重新上传'}});
    return {data:{ids:result.rows.map(row=>row.id)}};
  });
  app.post('/files', { config: { permission: 'file.upload' } }, async (request, reply) => {
    let body: Buffer | undefined;
    let poster:Buffer|undefined;
    let originalName = '';
    let metadataText: string | undefined;
    let draftText:string|undefined;
    for await (const part of request.parts({ limits: { fileSize: 10 * 1024 * 1024, files: 2, fields: 2, parts: 4, fieldSize: 512, fieldNameSize: 50 } })) {
      if (part.type === 'file') {
        if(part.fieldname==='poster'&&!poster){
          poster=await part.toBuffer();
          if(poster.length>imageUploadLimit){
            return reply.code(413).send({error:{message:`视频封面不能超过 2 MB（${imageUploadLimit.toLocaleString('zh-CN')} 字节），当前为 ${poster.length.toLocaleString('zh-CN')} 字节`}});
          }
        }
        else if(part.fieldname==='file'&&!body){originalName=part.filename.slice(0,255);body=await part.toBuffer();}
        else return reply.code(400).send({error:{message:'文件字段无效或重复'}});
      } else {
        if(typeof part.value!=='string'||part.valueTruncated)return reply.code(400).send({error:{message:'上传参数无效'}});
        if(part.fieldname==='metadata'&&metadataText===undefined)metadataText=part.value;
        else if(part.fieldname==='draft'&&draftText===undefined&&part.value==='true')draftText=part.value;
        else return reply.code(400).send({error:{message:'上传参数无效或重复'}});
      }
    }
    if (!body) return reply.code(400).send({ error: { message: '请选择文件' } });
    const detected = await fileTypeFromBuffer(body);
    if (!detected || !allowed.has(detected.mime)) return reply.code(415).send({ error: { message: '仅支持常用图片、音频和 MP4 文件' } });
    if (detected.mime.startsWith('image/') && body.length > imageUploadLimit) {
      return reply.code(413).send({ error: { message: `图片不能超过 2 MB（${imageUploadLimit.toLocaleString('zh-CN')} 字节），当前为 ${body.length.toLocaleString('zh-CN')} 字节` } });
    }
    let value: unknown;
    try { value = JSON.parse(metadataText ?? ''); } catch { return reply.code(400).send({ error: { message: '请先读取有效的媒体信息再上传' } }); }
    const parsed = mediaMetadataSchema.safeParse(value);
    if (!parsed.success) return reply.code(400).send({ error: { message: '媒体尺寸或时长无效' } });
    const metadata = parsed.data;
    const image = detected.mime.startsWith('image/');
    const video = detected.mime.startsWith('video/');
    if(poster&&(!video||(await fileTypeFromBuffer(poster))?.mime!=='image/jpeg'))return reply.code(400).send({error:{message:'仅视频支持 JPEG 封面'}});
    if ((image || video ? metadata.width === null || metadata.height === null : metadata.width !== null || metadata.height !== null) || (image ? metadata.durationMs !== null : metadata.durationMs === null)) {
      return reply.code(400).send({ error: { message: '媒体信息与文件类型不匹配' } });
    }
    const id = randomUUID();
    const ownerId = (request as typeof request & { admin: { id: string } }).admin.id;
    const storage = registry.active;
    const key = materialObjectKey(detected.mime,id,detected.ext);
    const posterKey=poster?materialObjectKey('video/mp4',id+'-poster','jpg'):null;
    // 先记录存储意图，异常时可追踪对象；不在数据库事务内等待云存储。
    await pool.query('insert into uploaded_files (id, owner_admin_id, provider, location, object_key, original_name, mime_type, size, status, width, height, duration_ms, poster_key) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)', [id, ownerId, storage.provider, storage.location, key, originalName, detected.mime, body.length, 'uploading', metadata.width, metadata.height, metadata.durationMs,posterKey]);
    try {
      await storage.put(key, body, detected.mime);
      if(poster&&posterKey)await storage.put(posterKey,poster,'image/jpeg');
      await pool.query("update uploaded_files set status=$2 where id=$1", [id,draftText==='true'?'draft':'ready']);
    } catch {
      await pool.query("update uploaded_files set status='failed' where id=$1", [id]).catch(() => undefined);
      // 保留失败记录以便后续清理；随机键不会覆盖其他文件。
      return reply.code(503).send({ error: { message: '上传失败，请稍后重试' } });
    }
    return { data: { id, mimeType: detected.mime, size: body.length, ...metadata,posterPath:posterKey?fileResourcePath({id,provider:storage.provider,object_key:posterKey},`/api/admin/v1/files/${id}/poster`):null, path: fileResourcePath({ id, provider: storage.provider, object_key: key }) } };
  });
  for(const poster of [false,true])app.get(poster?'/files/:id/poster':'/files/:id/content', { config: { permission: 'file.upload' } }, async (request, reply) => {
    const parsed = paramsSchema.safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ error: { message: '文件标识无效' } });
    const admin = (request as typeof request & { admin: { id: string } }).admin;
    const result = await pool.query(`select * from uploaded_files where id=$1 and (
      (owner_admin_id=$2 and status in ('ready','draft')) ${poster?'':"or (status='chat-private' and deleted_at is null)"})`, [parsed.data.id, admin.id]);
    if (result.rows.length !== 1) return reply.code(404).send({ error: { message: '文件不存在或无权访问' } });
    const file = result.rows[0];
    if(poster&&!file.poster_key)return reply.code(404).send({error:{message:'视频封面不存在'}});
    reply.header('Cache-Control', 'private, no-store').header('X-Content-Type-Options', 'nosniff');
    try {
      if(file.status==='chat-private'){
        const image=await readStoredChatPhoto(registry,file);
        return reply.type(image.mime).send(image.body);
      }
      const storage = registry.adapters.get(file.provider);
      if (!storage || storage.location !== file.location) return reply.code(503).send({ error: { message: '原文件存储配置不可用' } });
      const content = await storage.read(poster?file.poster_key:file.object_key);
      if (content.url) return reply.redirect(content.url);
      return reply.type(poster?'image/jpeg':file.mime_type).send(content.body);
    } catch { return reply.code(503).send({ error: { message: '文件暂时无法读取' } }); }
  });
}
