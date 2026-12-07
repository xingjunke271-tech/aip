import type { ManagedAssetItem, ManagedAffinityEvent } from '@aip/contracts';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { adminActor, AdminOperationError, runAdminOperation } from '../../administration/admin-operation.js';
import { assetPriceSchema, giftIdSchema, heartTicketId } from './asset-catalog-rules.js';
import { affinityMaximum } from '../relationship/chat-affinity.js';
import { photoSettingsInput, readChatPhotoSettings } from '../photos/chat-photo-settings.js';

const catalogId = z.union([giftIdSchema, z.literal(heartTicketId)]);
const assetInput = z.object({
  id: catalogId,
  version: z.number().int().min(1).max(2147483647).optional(),
  name: z.string().trim().min(1).max(60),
  icon: z.string().trim().min(1).max(16),
  price: assetPriceSchema,
  growth: z.number().int().min(0).max(affinityMaximum / 100),
  sortOrder: z.number().int().min(0).max(100000),
  enabled: z.boolean(),
}).strict().refine(item => item.id === heartTicketId ? item.growth === 0 && item.version !== undefined : item.growth > 0);

const idFilter = z.union([z.uuid(), z.literal('')]).default('').transform(value => value || null);
const affinityQuery = z.object({
  userId: idFilter,
  characterId: idFilter,
  source: z.enum(['', 'chat', 'gift']).default(''),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
}).strict();
const catalogColumns = 'id,kind,name,icon,price,growth,sort_order as "sortOrder",enabled,coalesce(version,1) as version';

// 注册道具目录维护与好感度变动查询，按后台角色分别授权。
export function registerAdminAssetRoutes(app: FastifyInstance, pool: pg.Pool) {
  app.get('/assets/photo-settings', {config:{permission:'asset.read'}}, async (_request,reply) => {
    reply.header('Cache-Control','private, no-store');
    return {data:await readChatPhotoSettings(pool)};
  });
  app.post('/assets/photo-settings', {bodyLimit:320000,config:{permission:'asset.write'}}, async (request,reply) => {
    const parsed = photoSettingsInput.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({error:{message:'请检查图片消耗数量、预设名称、描述和提示词'}});
    const {version,...runtime} = parsed.data;
    const data = await runAdminOperation(pool,adminActor(request),{
      lock:'chat-photo-settings',permission:'asset.write',security:true,action:'asset.photo.settings',target:'chat-photo',
    },async db=>{
      const current = await readChatPhotoSettings(db);
      if (current.version!==version) throw new AdminOperationError(409,'拍照配置已更新，请重新加载');
      if (!version) await db.query("insert into ai_settings(id,runtime,version) values('chat-photo',$1,1)",[JSON.stringify(runtime)]);
      else {
        const change=await db.query("update ai_settings set runtime=$1,version=$2+1,updated_at=now() where id='chat-photo' and version=$2",[JSON.stringify(runtime),version]);
        if (change.rowCount!==1) throw new AdminOperationError(409,'拍照配置已更新，请重新加载');
      }
      return {...runtime,version:version+1};
    });
    return {data};
  });

  app.get('/assets/catalog', { config: { permission: 'asset.read' } }, async (_request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const data = await pool.query<ManagedAssetItem>('select '+catalogColumns+' from asset_catalog order by sort_order,id');
    return { data: data.rows };
  });

  app.post('/assets/catalog', { bodyLimit: 4096, config: { permission: 'asset.write' } }, async (request, reply) => {
    const parsed = assetInput.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: { message: '请检查道具标识、价格、好感度和排序' } });
    const { id, version, name, icon, price, growth, sortOrder, enabled } = parsed.data;
    const kind = id === heartTicketId ? 'ticket' : 'gift';
    const target = await runAdminOperation(pool, adminActor(request), {
      lock: 'asset-catalog:'+id, permission: 'asset.write', security: true,
      action: version === undefined ? 'asset.catalog.create' : 'asset.catalog.update', target: id,
    }, async client => {
      const fields = [id, kind, name, icon, price, growth, sortOrder, enabled];
      if (version === undefined) {
        const existing = await client.query('select id from asset_catalog where id=$1 limit 1', [id]);
        if (existing.rows.length) throw new AdminOperationError(409, '道具标识已存在');
        await client.query('insert into asset_catalog (id,kind,name,icon,price,growth,sort_order,enabled) values ($1,$2,$3,$4,$5,$6,$7,$8)', fields);
      } else {
        const updated = await client.query(`
          update asset_catalog set name=case when kind='gift' then $3 else name end,
            icon=case when kind='gift' then $4 else icon end,
            price=$5,growth=$6,sort_order=$7,enabled=$8,version=$9::int+1
          where id=$1 and kind=$2 and coalesce(version,1)=$9
        `, [...fields, version]);
        if (updated.rowCount !== 1) throw new AdminOperationError(409, '道具已变更或不存在，请刷新列表后重试');
      }
      return id;
    });
    return reply.code(version === undefined ? 201 : 200).send({ data: { id: target } });
  });

  app.get('/affinity/events', { config: { permission: 'affinity.read' } }, async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const parsed = affinityQuery.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: { message: '请检查用户 ID、角色 ID 或分页参数' } });
    const { userId, characterId, source, page, pageSize } = parsed.data;
    const filter = "where ($1::uuid is null or user_id=$1) and ($2::uuid is null or character_id=$2) and ($3='' or source=$3)";
    const params = [userId, characterId, source];
    const [events, count] = await Promise.all([
      pool.query<ManagedAffinityEvent>(`
        select e.source_id as "sourceId",e.user_id as "userId",p.nickname as "userName",
          e.character_id as "characterId",coalesce(c.published_data->>'name',c.name) as "characterName",
          e.source,e.units,coalesce(a.value,0) as current,coalesce(a.highest,0) as highest,e.created_at as "createdAt"
        from (
          select user_id,character_id,source_id,source,units,created_at from character_affinity_events ${filter}
          order by created_at desc,source_id desc limit $4 offset $5
        ) e
        left join user_profiles p on p.user_id=e.user_id
        left join characters c on c.id=e.character_id
        left join character_affinities a on a.user_id=e.user_id and a.character_id=e.character_id
        order by e.created_at desc,e.source_id desc
      `, [...params, pageSize, (page - 1) * pageSize]),
      pool.query<{total: number}>('select count(*)::int as total from character_affinity_events '+filter, params),
    ]);
    return { data: events.rows, pagination: { page, pageSize, total: count.rows[0]!.total } };
  });
}
