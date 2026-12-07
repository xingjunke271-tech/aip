import type { FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { characterDraftSchema, characterIdSchema, characterListSchema, characterVersionSchema } from './character.schema.js';
import { characterHasDraftSql } from './character-publication.js';
import { characterView, mutateCharacter } from './character.service.js';
import type { createStorageRegistry } from '../file/storage.js';
import { fileResourcePath } from '../file/storage.js';

type ResourceCharacter = Record<string, unknown> & { id: string; cover_file_id?: string; photo_reference_file_id?: string; voice_file_id?: string; media?: { fileId: string }[] };

// 批量加载已授权角色绑定的素材路径，避免列表逐条查询。
async function characterResources(pool: pg.Pool, rows: ResourceCharacter[]) {
  const ids = [...new Set(rows.flatMap(row => [row.cover_file_id, row.photo_reference_file_id, row.voice_file_id, ...(row.media ?? []).map((item: { fileId: string }) => item.fileId)]).filter(Boolean))];
  const files = ids.length ? (await pool.query("select id,provider,object_key,poster_key,mime_type,width,height,duration_ms from uploaded_files where id=any($1::uuid[]) and status='ready'", [ids])).rows : [];
  const byId = new Map(files.map(file => [file.id, file]));
  return rows.map(row => ({ ...characterView(row), resources: [row.cover_file_id, row.photo_reference_file_id, row.voice_file_id, ...(row.media ?? []).map((item: { fileId: string }) => item.fileId)].filter(Boolean).flatMap(id => {
    const file = byId.get(id);
    return file ? [{ id: file.id, path: fileResourcePath(file, `/api/admin/v1/characters/${row.id}/files/${file.id}`), posterPath:file.poster_key?fileResourcePath({...file,object_key:file.poster_key},`/api/admin/v1/characters/${row.id}/files/${file.id}/poster`):null, mimeType: file.mime_type, width: file.width, height: file.height, durationMs: file.duration_ms }] : [];
  }) }));
}

// 注册受后台角色权限保护的业务角色维护接口。
export function registerCharacterRoutes(app: FastifyInstance, pool: pg.Pool, storage: ReturnType<typeof createStorageRegistry>) {
  app.get('/characters', { config: { permission: 'character.read' } }, async (request, reply) => {
    const parsed = characterListSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: { message: '角色查询参数无效' } });
    const { keyword, status, gender, page, pageSize } = parsed.data;
    const where = "where ($1='' or strpos(lower(name),lower($1))>0) and ($2='' or status=$2) and ($3='' or gender=$3)";
    // 先确定当前页，再按角色索引关联汇总，不扫描聊天或消费明细。
    const rows = await pool.query(`with page as materialized (select id,name,gender,age,occupation,signature,country_region,appearance_style,tags,status,version,sort_order,cover_file_id,updated_at,published_at,${characterHasDraftSql()} as has_draft from characters ${where} order by sort_order,id desc limit $4 offset $5) select p.*,to_jsonb(s) as statistics_summary from page p left join character_statistics s on s.character_id=p.id order by p.sort_order,p.id desc`, [keyword, status, gender, pageSize, (page - 1) * pageSize]);
    const count = await pool.query(`select count(*)::int as total from characters ${where}`, [keyword, status, gender]);
    return { data: await characterResources(pool, rows.rows), pagination: { page, pageSize, total: count.rows[0].total } };
  });
  app.get('/characters/:id', { config: { permission: 'character.read' } }, async (request, reply) => {
    const parsed = characterIdSchema.safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ error: { message: '角色标识无效' } });
    const rows = (await pool.query(`select c.*,${characterHasDraftSql('c')} as has_draft,to_jsonb(s) as statistics_summary from characters c left join character_statistics s on s.character_id=c.id where c.id=$1`, [parsed.data.id])).rows;
    if (rows.length !== 1) return reply.code(404).send({ error: { message: '角色不存在' } });
    return { data: (await characterResources(pool, rows))[0] };
  });
  app.post('/characters', { config: { permission: 'character.write' } }, async (request, reply) => {
    const parsed = characterDraftSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: { message: '请填写有效的角色资料，角色须为成年人' } });
    return { data: await mutateCharacter(pool, storage, actorId(request), null, null, 'save', parsed.data) };
  });
  app.post('/characters/:id', { config: { permission: 'character.write' } }, async (request, reply) => {
    const params = characterIdSchema.safeParse(request.params);
    const parsed = characterDraftSchema.safeExtend({ version: z.number().int().min(1) }).strict().safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: { message: '角色资料或版本无效' } });
    const { version, ...draft } = parsed.data;
    return { data: await mutateCharacter(pool, storage, actorId(request), params.data.id, version, 'save', draft) };
  });
  for (const action of ['publish', 'offline'] as const) app.post(`/characters/:id/${action}`, { config: { permission: 'character.write' } }, async (request, reply) => {
    const params = characterIdSchema.safeParse(request.params); const parsed = characterVersionSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: { message: '角色标识或版本无效' } });
    return { data: await mutateCharacter(pool, storage, actorId(request), params.data.id, parsed.data.version, action) };
  });
  for (const path of ['/characters/:id/cover', '/characters/:id/files/:fileId', '/characters/:id/files/:fileId/poster']) app.get(path, { config: { permission: 'character.read' } }, async (request, reply) => {
    const params = z.object({ id: z.uuid(), fileId: z.uuid().optional() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: { message: '角色标识无效' } });
    // 已绑定角色的封面是团队业务资源，仍不开放原上传文件的私人读取接口。
    const files = params.data.fileId
      ? (await pool.query("select f.* from characters c join uploaded_files f on f.id=$2 where c.id=$1 and f.status='ready' and (c.cover_file_id=f.id or c.photo_reference_file_id=f.id or c.voice_file_id=f.id or c.media @> jsonb_build_array(jsonb_build_object('fileId',f.id::text)))", [params.data.id, params.data.fileId])).rows
      : (await pool.query("select f.* from characters c join uploaded_files f on f.id=c.cover_file_id where c.id=$1 and f.status='ready' and f.mime_type like 'image/%'", [params.data.id])).rows;
    if (files.length !== 1) return reply.code(404).send({ error: { message: '角色素材不存在或未绑定' } });
    const poster=path.endsWith('/poster');
    const file = files[0];
    if(poster&&!file.poster_key)return reply.code(404).send({error:{message:'视频封面不存在'}});
    const adapter = storage.adapters.get(file.provider);
    if (!adapter || adapter.location !== file.location) return reply.code(503).send({ error: { message: '封面存储不可用' } });
    reply.header('Cache-Control', 'private, no-store').header('X-Content-Type-Options', 'nosniff');
    try { const object = await adapter.read(poster?file.poster_key:file.object_key); return object.url ? reply.redirect(object.url) : reply.type(poster?'image/jpeg':file.mime_type).send(object.body); }
    catch { return reply.code(503).send({ error: { message: '封面暂时无法读取' } }); }
  });
}

// 读取入口鉴权后提供的后台操作者标识。
function actorId(request: FastifyRequest) { return (request as FastifyRequest & { admin: { id: string } }).admin.id; }
