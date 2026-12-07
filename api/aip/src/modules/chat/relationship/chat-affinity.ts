import type pg from 'pg';
import affinityStages from '@aip/contracts/affinity-stages.json' with { type: 'json' };

export const affinityMaximum = 10000;
export const giftDailyLimit = 2;
export const CHAT_CHARACTER_CHANNEL = 'aip:chat:character';
const stageThresholds = affinityStages.slice(1).map(stage => stage.min * 100);
export type ChatAffinityScore = { units: number };

/** 读取模型建议的 0–1 点好感度，转换为百分之一点。 */
export function readAffinityScore(value?: string): ChatAffinityScore | undefined {
  if (!value?.trim()) return undefined;
  const score = Number(value);
  if (!Number.isFinite(score) || score < 0 || score > 1) return undefined;
  return { units: Math.round(score * 100) };
}

/** 按结算前的当前阶段调整聊天加分，并限制在满值以内。 */
export function applyChatScore(value: number, raw: number) {
  if (raw <= 0) return 0;
  const stageIndex = stageThresholds.filter(threshold => value >= threshold).length;
  const scaled = raw * affinityStages[stageIndex]!.chatScoreMultiplier;
  return Math.min(Math.floor(scaled), Math.max(0, affinityMaximum - value));
}

/** 生成好感度、历史解锁进度和角色归属状态。 */
export function affinityView(value = 0, highest = 0, privateRole = false) {
  const current = privateRole ? affinityMaximum : value;
  const peak = privateRole ? affinityMaximum : highest;
  return {
    current: Math.floor(current / 10) / 10, highest: Math.floor(peak / 10) / 10,
    stage: 1 + stageThresholds.filter(threshold => peak >= threshold).length, privateRole,
  };
}

/** 读取关系及账号当地的计分日，缺省使用上海时区。 */
export async function readAffinitySettlement(db: pg.PoolClient, user: string, character: string, deliveredAt?: Date) {
  const row = (await db.query<{ value: number; highest: number; timezone: string; now: Date }>(`
    select coalesce(a.value,0) as value,coalesce(a.highest,0) as highest,
      coalesce(p.timezone,'Asia/Shanghai') as timezone,clock_timestamp() as now
    from users u left join user_preferences p on p.user_id=u.id
    left join character_affinities a on a.user_id=u.id and a.character_id=$2 where u.id=$1
  `, [user,character])).rows[0];
  if (!row) throw new Error('AFFINITY_USER_MISSING');
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: row.timezone, year:'numeric',month:'2-digit',day:'2-digit' }).format(deliveredAt ?? row.now);
  return { value:row.value,highest:row.highest,day };
}

/** 在聊天事务锁内记录好感度结算。 */
export async function writeAffinity(db: pg.PoolClient, input: {
  user: string; character: string; source: 'chat' | 'gift'; sourceId: string;
  previous: {value:number;highest:number;day:string}; units: number; reason?: string; deliveredAt?:Date;
}) {
  const {user,character,source,sourceId,previous,units,reason}=input;
  const next = previous.value + units;
  const highest = Math.max(previous.highest,next);
  if (units !== 0) {
    const completedAt=previous.highest<affinityMaximum && highest>=affinityMaximum ? input.deliveredAt??new Date() : null;
    const updated = await db.query(`update character_affinities set value=$3,highest=$4,updated_at=now(),
      completed_at=coalesce(completed_at,$5) where user_id=$1 and character_id=$2`,[user,character,next,highest,completedAt]);
    if (!updated.rowCount) await db.query('insert into character_affinities (user_id,character_id,value,highest,completed_at) values ($1,$2,$3,$4,$5)',
      [user,character,next,highest,completedAt]);
  }
  await db.query(`insert into character_affinity_events (user_id,character_id,source,source_id,day,units,reason)
    values ($1,$2,$3,$4,$5,$6,$7)`,[user,character,source,sourceId,previous.day,units,reason??null]);
  return affinityView(next,highest);
}

/** 扫描首条回复已可见且尚未结算的聊天轮次，按轮次一次性结算评分。 */
export async function settleDeliveredChatScores(pool: pg.Pool) {
  const db = await pool.connect();
  try {
    await db.query('begin');
    await db.query("select pg_advisory_xact_lock(hashtextextended('ai-admission:chat',0))");
    // 模型只给整轮评分，含送礼或工具栏拍照的输入轮次跳过聊天结算。
    const { rows } = await db.query<{ id:string; character_id:string; user_id:string; score:ChatAffinityScore & { reason?:string }; eligible:boolean; visible_at:Date }>(`
      select r.id,v.character_id,v.user_id,coalesce(r.first_visible_at,r.closed_at) as visible_at,t.result->'affinityScore' as score,
        (u.status='active' and c.status='published' and c.private_owner_id is null) as eligible
      from chat_reply_rounds r join ai_tasks t on t.chat_round_id=r.id and t.status='completed'
      join chat_conversations v on v.id=r.conversation_id
      join users u on u.id=v.user_id join characters c on c.id=v.character_id
      where r.status in ('delivering','completed') and t.result ? 'affinityScore'
        and coalesce(r.first_visible_at,r.closed_at)<=statement_timestamp()
        and not exists (
          select 1 from chat_messages m where m.task_id=t.id and m.role='user' and m.part=0
            and m.type in ('gift','photo-action')
        )
        and not exists(select 1 from character_affinity_events e where e.source='chat' and e.source_id=r.id)
      order by visible_at,r.id limit 50
    `);
    const updates: {userId:string;characterId:string}[]=[];
    for (const row of rows) {
      const previous = await readAffinitySettlement(db,row.user_id,row.character_id,row.visible_at);
      const units = row.eligible ? applyChatScore(previous.value,row.score.units) : 0;
      await writeAffinity(db,{user:row.user_id,character:row.character_id,source:'chat',sourceId:row.id,previous,units,reason:row.score.reason,deliveredAt:row.visible_at});
      updates.push({userId:row.user_id,characterId:row.character_id});
    }
    await db.query('commit');
    return updates;
  } catch (error) { await db.query('rollback'); throw error; }
  finally { db.release(); }
}
