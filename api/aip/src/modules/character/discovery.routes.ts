import { characterInteractionSql } from '../market/market-access.js';
import { clientError } from '../../locales/client-errors.js';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import type { PublicCharacter } from '@aip/contracts';
import type { createStorageRegistry } from '../file/storage.js';
import { isClientWriteOriginAllowed, readClientAccount } from '../user-management/client-auth.routes.js';
import { updateCharacterInteractionCounts } from './character-statistics.js';
import { publishedCharacterCoverUrl, publishedCoverFileSql, publishedCoverJoin, type PublishedCoverFile } from './character-publication.js';

const filters = z.object({
  language: z.enum(['zh-CN', 'zh-TW', 'en', 'ja', 'ko']).default('zh-CN'),
  filter: z.enum(['recommended', 'men', 'women', 'favorites', 'all']).default('recommended'),
  keyword: z.string().trim().max(40).default(''),
  page: z.coerce.number().int().min(1).max(10000).default(1),
}).strict();
const pageSize = 24;
const favoriteInput = z.object({ favorited: z.boolean() }).strict();
const characterId = z.object({ id: z.uuid() });

// 注册发现筛选、本人收藏及角色封面接口。
export function registerDiscovery(app: FastifyInstance, pool: pg.Pool, storage: ReturnType<typeof createStorageRegistry>, resourceDomain: string,
  rateLimit?: (key: string, limit: number, seconds: number) => Promise<boolean>) {
  app.get('/api/v1/discovery/characters', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const parsed = filters.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send(clientError(request, 'invalidCharacterFilters'));
    const { keyword, filter, page, language } = parsed.data;
    const account = await readClientAccount(pool, request);
    if (filter === 'favorites' && !account) return reply.code(401).send(clientError(request, 'signInRequired'));
    const recommendedGender = account?.gender === '男' ? '女' : account?.gender === '女' ? '男' : '';
    const gender = filter === 'men' ? '男' : filter === 'women' ? '女' : filter === 'recommended' ? recommendedGender : '';
    const { rows } = await pool.query<Omit<PublicCharacter,'coverUrl'> & { cover: PublishedCoverFile | null }>(`
      select c.id,c.published_data->>'name' as name,c.published_data->>'gender' as gender,
        c.published_data->'age' as age,coalesce(nullif(c.published_data->'translations'->'locales'->($7::text)->>'occupation',''),c.published_data->>'occupation','') as occupation,
        coalesce(nullif(c.published_data->'translations'->'locales'->($7::text)->>'signature',''),c.published_data->>'signature','') as signature,
        c.published_data->>'countryRegion' as "countryRegion",${publishedCoverFileSql} as cover,
        (f.character_id is not null) as favorited,
        ${characterInteractionSql('$3::uuid')} as "canChat"
      from characters c
      ${publishedCoverJoin}
      left join character_favorites f on f.character_id=c.id and f.user_id=$3
      left join character_statistics s on s.character_id=c.id and $4='recommended'
      where c.status='published' and c.published_data is not null and (c.private_owner_id is null or $4='favorites')
        and ($4<>'favorites' or f.character_id is not null)
        and ($1='' or strpos(lower(c.published_data->>'name'),lower($1))>0)
        and ($2='' or c.published_data->>'gender'=$2)
      order by case when $4='recommended' then coalesce(s.chat_starts,0)+coalesce(s.favorites,0) end desc nulls last,
        case when $4='favorites' then f.created_at end desc nulls last,
        (c.published_data->'sortOrder') asc nulls last,c.id desc limit $5 offset $6
    `, [keyword, gender, account?.id ?? null, filter, pageSize + 1, (page - 1) * pageSize, language]);
    const data: PublicCharacter[] = rows.slice(0, pageSize).map(({ cover, ...item }) => ({
      ...item,
      coverUrl: publishedCharacterCoverUrl(item.id,cover,storage,resourceDomain),
    }));
    return { data, pagination: { nextPage: rows.length > pageSize && page < 10000 ? page + 1 : null } };
  });

  if (rateLimit) app.put('/api/v1/discovery/characters/:id/favorite', { bodyLimit: 1024 }, async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    if (!isClientWriteOriginAllowed(request)) return reply.code(403).send(clientError(request, 'invalidOrigin'));
    const path = characterId.safeParse(request.params);
    const input = favoriteInput.safeParse(request.body);
    if (!path.success || !input.success) return reply.code(400).send(clientError(request, 'invalidRequest'));
    const account = await readClientAccount(pool, request);
    if (!account) return reply.code(401).send(clientError(request, 'signInRequired'));
    if (!await rateLimit('character-favorite:' + account.id, 60, 60)) return reply.code(429).send(clientError(request, 'favoriteLimited'));
    const { id } = path.data;
    const { favorited } = input.data;
    const db = await pool.connect();
    try {
      await db.query('begin');
      await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [`character-favorite:${account.id}:${id}`]);
      if (favorited) {
        const exists = await db.query('select 1 from character_favorites where user_id=$1 and character_id=$2 limit 1', [account.id,id]);
        if (!exists.rowCount) {
          const available = await db.query(`select id from characters where id=$1 and status='published'
            and published_data is not null and private_owner_id is null for share`, [id]);
          if (available.rowCount !== 1) {
            await db.query('rollback');
            return reply.code(404).send(clientError(request, 'favoriteUnavailable'));
          }
          await db.query('insert into character_favorites (user_id,character_id) values ($1,$2)', [account.id,id]);
          await updateCharacterInteractionCounts(db,id,1,0);
        }
      } else {
        const removed = await db.query('delete from character_favorites where user_id=$1 and character_id=$2', [account.id,id]);
        if (removed.rowCount) await updateCharacterInteractionCounts(db,id,-1,0);
      }
      await db.query('commit');
      return { data: { favorited } };
    } catch (error) { await db.query('rollback'); throw error; } finally { db.release(); }
  });

  app.get('/api/v1/discovery/characters/:id/cover', async (request, reply) => {
    const parsed = characterId.safeParse(request.params);
    if (!parsed.success) return reply.code(400).send(clientError(request, 'invalidCharacterId'));
    const coverQuery = `
      select cf.location,cf.object_key,cf.mime_type
      from characters c ${publishedCoverJoin}
      where c.id=$1 and cf.provider='local' and `;
    let { rows } = await pool.query(coverQuery + "c.status='published' limit 2",[parsed.data.id]);
    if (!rows.length) {
      const account = await readClientAccount(pool,request);
      if (account) {
        ({rows}=await pool.query(coverQuery + `exists (
          select 1 from chat_conversations v where v.user_id=$2 and v.character_id=c.id
        ) limit 2`,[parsed.data.id,account.id]));
      }
    }
    if (rows.length !== 1) return reply.code(404).send(clientError(request, 'coverMissing'));
    const file = rows[0];
    const adapter = storage.adapters.get('local');
    if (!adapter || adapter.location !== file.location) return reply.code(503).send(clientError(request, 'coverUnavailable'));
    reply.header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff');
    try {
      const {body}=await adapter.read(file.object_key);
      if (!body) return reply.code(404).send(clientError(request, 'coverMissing'));
      return reply.type(file.mime_type).send(body);
    } catch {
      return reply.code(404).send(clientError(request, 'coverUnavailable'));
    }
  });
}
