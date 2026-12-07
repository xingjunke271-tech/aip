import type pg from 'pg';
import { z } from 'zod';

const counter = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable();
const statisticsSchema = z.object({ chatCredits: counter, heartTickets: counter, images: counter, audioMessages: counter, videos: counter, callSeconds: counter }).strict();
const snapshotSchema = z.object({ characterId: z.uuid(), sourceVersion: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER), statistics: statisticsSchema }).strict();

// 将 PG 汇总计数映射为接口数字，缺失指标保持空值。
export function characterStatisticsView(summary?: Record<string, unknown> | null) {
  const value = (key: string) => summary?.[key] == null ? null : Number(summary[key]);
  return { favorites: value('favorites') ?? 0, chatStarts: value('chat_starts') ?? 0, chatCredits: value('chat_credits'), heartTickets: value('heart_tickets'), images: value('images'), audioMessages: value('audio_messages'), videos: value('videos'), callSeconds: value('call_seconds') };
}

// 在角色统计事务锁下调整收藏或开聊次数，与用户操作同事务提交。
export async function updateCharacterInteractionCounts(db: pg.PoolClient, characterId: string, favorites: -1 | 0 | 1, chatStarts: 0 | 1) {
  await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [`character-statistics:${characterId}`]);
  const updated = await db.query(`update character_statistics set favorites=greatest(0,coalesce(favorites,0)+$2),
    chat_starts=coalesce(chat_starts,0)+$3,updated_at=now() where character_id=$1`, [characterId,favorites,chatStarts]);
  if (updated.rowCount === 0) {
    await db.query('insert into character_statistics (character_id,favorites,chat_starts) values ($1,greatest(0,$2),$3)', [characterId,favorites,chatStarts]);
  } else if (updated.rowCount !== 1) throw new Error('角色统计存在重复记录');
}

// 按内部来源版本保存用量快照，独立于实时收藏与开聊次数。
export async function saveCharacterStatisticsSnapshot(pool: pg.Pool, input: unknown) {
  const snapshot = snapshotSchema.parse(input);
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [`character-statistics:${snapshot.characterId}`]);
    const character = (await client.query('select id from characters where id=$1', [snapshot.characterId])).rows;
    if (character.length !== 1) throw new Error('统计对应的角色不存在或数据异常');
    const existing = (await client.query('select source_version from character_statistics where character_id=$1', [snapshot.characterId])).rows;
    if (existing.length > 1) throw new Error('角色统计存在重复记录');
    if (existing.length && Number(existing[0].source_version) >= snapshot.sourceVersion) { await client.query('commit'); return false; }
    const s = snapshot.statistics;
    const values = [snapshot.characterId, s.chatCredits, s.heartTickets, s.images, s.audioMessages, s.videos, s.callSeconds, snapshot.sourceVersion];
    if (existing.length) await client.query('update character_statistics set chat_credits=$2,heart_tickets=$3,images=$4,audio_messages=$5,videos=$6,call_seconds=$7,source_version=$8,updated_at=now() where character_id=$1', values);
    else await client.query('insert into character_statistics (character_id,chat_credits,heart_tickets,images,audio_messages,videos,call_seconds,source_version) values ($1,$2,$3,$4,$5,$6,$7,$8)', values);
    await client.query('commit'); return true;
  } catch (error) { await client.query('rollback'); throw error; } finally { client.release(); }
}
