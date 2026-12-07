import { PNG } from 'pngjs';
import type { createStorageRegistry } from '../file/storage.js';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { characterDraftSchema, type CharacterDraft } from './character.schema.js';
import { characterHasDraftSql } from './character-publication.js';
import { characterStatisticsView } from './character-statistics.js';

type CharacterStorage = ReturnType<typeof createStorageRegistry>;

export class CharacterError extends Error {
  // 创建可转换为接口响应的角色业务错误。
  constructor(public statusCode: number, message: string) { super(message); }
}

// 将数据库草稿映射为后台字段，人设正文仅供有权限的后台查看。
export function characterView(row: Record<string, unknown>) {
  return { hasDraft:row.has_draft??false,id: row.id, name: row.name, gender: row.gender, age: row.age, occupation: row.occupation ?? '', signature:row.signature??'',translations:row.translations??null, countryRegion: row.country_region ?? null, description: row.description ?? '', publicDescription: row.public_description ?? '', tags: row.tags ?? [], coverFileId: row.cover_file_id ?? null, photoReferenceFileId:row.photo_reference_file_id??null, media: row.media ?? [], voiceFileId: row.voice_file_id ?? null, voiceReferenceText: row.voice_reference_text ?? '', status: row.status ?? 'draft', version: row.version ?? 1, sortOrder: row.sort_order ?? 0, publishedAt: row.published_at, updatedAt: row.updated_at, statistics: characterStatisticsView(row.statistics_summary as Record<string, unknown> | null) };
}

// 只在更换参考图时解码 PNG，确认同时包含透明区域和可见角色像素。
async function checkReferenceImage(storage: CharacterStorage, file: {provider:string; location:string; object_key:string; mime_type:string}) {
  if (file.mime_type !== 'image/png') throw new CharacterError(400,'生成形象参考图须为透明背景 PNG');
  const adapter = storage.adapters.get(file.provider);
  if (!adapter || adapter.location !== file.location) throw new CharacterError(503,'参考图存储不可用');
  const body = adapter.readPrivate ? await adapter.readPrivate(file.object_key) : (await adapter.read(file.object_key)).body;
  if (!body || body.length < 33 || body.readUInt32BE(16) * body.readUInt32BE(20) > 16_777_216)
    throw new CharacterError(400,'参考图无法读取或超过 1600 万像素');
  const image = await new Promise<PNG>((resolve,reject) => {
    new PNG().parse(body,(error,result) => error ? reject(new CharacterError(400,'参考图不是有效的 PNG')) : resolve(result));
  });
  let transparent=false, visible=false;
  for (let i=3;i<image.data.length;i+=4) {
    if (image.data[i]===0) transparent=true;
    else visible=true;
    if (transparent && visible) return;
  }
  throw new CharacterError(400,'请选择含可见角色和透明背景的 PNG');
}

// 一次加载素材，核对类型、大小和新绑定文件的上传者归属。
async function validateAssets(client: pg.PoolClient, storage: CharacterStorage, actorId: string, draft: CharacterDraft, row?: Record<string, unknown>) {
  const assets = [...draft.media, ...(draft.photoReferenceFileId ? [{fileId:draft.photoReferenceFileId,kind:'image'}] : []), ...(draft.coverFileId ? [{ fileId: draft.coverFileId, kind: 'image' }] : []), ...(draft.voiceFileId ? [{ fileId: draft.voiceFileId, kind: 'audio' }] : [])];
  if (!assets.length) return;
  const existingMedia = (row?.media ?? []) as CharacterDraft['media'];
  for (const item of draft.media) {
    if (existingMedia.some(old=>old.fileId===item.fileId && old.kind===item.kind)) continue;
    if (item.kind==='video') throw new CharacterError(400,'当前角色不支持新增视频');
    if (item.fileId!==draft.coverFileId && item.fileId!==draft.photoReferenceFileId) throw new CharacterError(400,'请将图片设为角色封面或形象参考图');
  }
  const retained = new Set([row?.cover_file_id, row?.photo_reference_file_id, row?.voice_file_id, ...existingMedia.map((item) => item.fileId)]);
  const files = (await client.query("select id,owner_admin_id,mime_type,size,provider,location,object_key,deleted_at from uploaded_files where id=any($1::uuid[]) and status='ready'", [[...new Set(assets.map((item) => item.fileId))]])).rows;
  for (const asset of assets) {
    const matches = files.filter((file) => file.id === asset.fileId);
    const file = matches[0];
    if (matches.length !== 1 || (!retained.has(asset.fileId) && file.owner_admin_id !== actorId)) throw new CharacterError(400, '请选择本人上传的有效素材');
    if (file.deleted_at && !retained.has(asset.fileId)) throw new CharacterError(400,'所选素材已删除');
    if (!String(file.mime_type).startsWith(`${asset.kind}/`)) throw new CharacterError(400, '素材类型不匹配');
    if (Number(file.size) > (asset.kind === 'image' ? 2 : 10) * 1024 * 1024) throw new CharacterError(400, asset.kind === 'image' ? '图片不能超过 2 MB' : '视频或音色样本不能超过 10 MB');
  }
  if (draft.photoReferenceFileId && draft.photoReferenceFileId!==row?.photo_reference_file_id) {
    await checkReferenceImage(storage,files.find(file=>file.id===draft.photoReferenceFileId)!);
  }
}

// 在角色事务锁内保存草稿或发布状态，并记录操作审计。
export async function mutateCharacter(pool: pg.Pool, storage: CharacterStorage, actorId: string, id: string | null, version: number | null, action: 'save' | 'publish' | 'offline', draft?: CharacterDraft) {
  const client = await pool.connect();
  const targetId = id ?? randomUUID();
  try {
    await client.query('begin');
    await client.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [`character:${targetId}`]);
    const existing = (await client.query(`select *,${characterHasDraftSql()} as has_draft from characters where id=$1`, [targetId])).rows;
    const row = existing[0];
    if (id && existing.length !== 1) throw new CharacterError(404, '角色不存在');
    if (id && (row.version ?? 1) !== version) throw new CharacterError(409, '角色已被修改，请关闭编辑并刷新后重试');
    if (draft) await validateAssets(client, storage, actorId, draft, row);
    let event: string;
    if (action === 'save' && draft) {
      const previousReference=row?.photo_reference_file_id as string|null|undefined;
      const values = [draft.name, draft.gender, draft.age, draft.occupation, draft.description, JSON.stringify(draft.tags), draft.coverFileId, draft.sortOrder, JSON.stringify(draft.media), draft.voiceFileId, draft.voiceReferenceText, draft.countryRegion, targetId,draft.signature,draft.translations?JSON.stringify(draft.translations):null,draft.publicDescription??null,draft.photoReferenceFileId===undefined?(previousReference??null):draft.photoReferenceFileId];
      if (id) await client.query("update characters set name=$1,gender=$2,age=$3,occupation=$4,description=$5,persona=$5,greeting='',tags=$6,cover_file_id=$7,sort_order=$8,media=$9,voice_file_id=$10,voice_reference_text=$11,country_region=$12,signature=$14,translations=$15,public_description=coalesce($16,public_description),photo_reference_file_id=$17,version=coalesce(version,1)+1,updated_at=now() where id=$13", values);
      else await client.query("insert into characters (name,gender,age,occupation,description,persona,tags,cover_file_id,sort_order,media,voice_file_id,voice_reference_text,country_region,id,status,version,signature,translations,public_description,photo_reference_file_id) values ($1,$2,$3,$4,$5,$5,$6,$7,$8,$9,$10,$11,$12,$13,'draft',1,$14,$15,$16,$17)", values);
      event = id ? 'character.update' : 'character.create';
    } else if (action === 'publish') {
      if(row.status==='published'&&!row.has_draft)throw new CharacterError(409,'没有待发布的新草稿');
      const candidate = characterDraftSchema.safeParse({ name: row.name, gender: row.gender, age: row.age, occupation: row.occupation,signature:row.signature??'',translations:row.translations??null, countryRegion: row.country_region ?? null, description: row.description, publicDescription: row.public_description ?? '', tags: row.tags ?? [], coverFileId: row.cover_file_id, photoReferenceFileId:row.photo_reference_file_id??null, sortOrder: row.sort_order ?? 0, media: row.media ?? [], voiceFileId: row.voice_file_id ?? null, voiceReferenceText: row.voice_reference_text ?? '' });
      if (!candidate.success) throw new CharacterError(400, '请先补全有效的角色基础资料、设定及与原稿一致的译文');
      const draft=candidate.data;const missing:string[]=[];
      if(!draft.coverFileId)missing.push('封面');
      if(!draft.voiceFileId)missing.push('音色');
      if(!draft.signature.trim())missing.push('角色签名');
      if(!draft.countryRegion)missing.push('国家／地区');
      const languages=['zh-TW','en','ja','ko'] as const;
      for(const [field,label] of [['occupation','职业'],['signature','角色签名'],['description','角色设定']] as const){
        if(languages.some(language=>!draft.translations?.locales[language]?.[field]?.trim()))missing.push(`${label}完整译文（繁中、英文、日文、韩文）`);
      }
      if(missing.length)throw new CharacterError(400,'上架前请补全：'+missing.join('、'));
      await validateAssets(client, storage, actorId, candidate.data, row);
      await client.query("update characters set status='published',published_data=$1,published_at=now(),updated_at=now(),version=coalesce(version,1)+1 where id=$2", [JSON.stringify({...candidate.data,photoReferenceFileId:candidate.data.photoReferenceFileId??null}), targetId]);
      event = 'character.publish';
    } else {
      if (row.status !== 'published') throw new CharacterError(409, '角色尚未上架');
      await client.query("update characters set status='offline',updated_at=now(),version=coalesce(version,1)+1 where id=$1", [targetId]);
      event = 'character.offline';
    }
    await client.query('insert into admin_audit_logs (admin_user_id,action,target_id) values ($1,$2,$3)', [actorId, event, targetId]);
    const result = (await client.query(`select c.*,${characterHasDraftSql('c')} as has_draft,to_jsonb(s) as statistics_summary from characters c left join character_statistics s on s.character_id=c.id where c.id=$1`, [targetId])).rows[0];
    await client.query('commit'); return characterView(result);
  } catch (error) { await client.query('rollback'); throw error; } finally { client.release(); }
}

