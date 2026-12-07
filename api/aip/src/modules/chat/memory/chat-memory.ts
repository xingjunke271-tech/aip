import { createHash, randomUUID } from 'node:crypto';
import type pg from 'pg';
import { z } from 'zod';
import type { ClientChatMemory, ClientLocale } from '@aip/contracts';
import { scheduleTimedChatMemory } from '../outreach/chat-proactive.js';
import { activeChatConversationSql } from '../conversation/chat-conversation.js';

const capacity = 100;
const preferredNamePrefixes: Record<ClientLocale,string> = {
  'zh-CN':'称呼偏好：', 'zh-TW':'稱呼偏好：', en:'Preferred name: ', ja:'呼び方：', ko:'선호하는 호칭: ',
};
const preferredNameMarkers = Object.values(preferredNamePrefixes);
const preferredNameText = z.string().trim().min(1).max(40).refine(value => !/[\u0000-\u001f\u007f]/u.test(value));
const memoryText = z.string().trim().min(1).max(240).refine(value => /[\p{L}\p{N}]/u.test(value) && !value.includes('\0'));
const memoryDate = z.string().refine(value => /^\d{2}-\d{2}$/.test(value)
  ? z.iso.date().safeParse('2000-' + value).success : z.iso.date().safeParse(value).success);
const memoryTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
export const chatMemoryDelete = z.object({ version: z.number().int().positive() }).strict();

type MemoryRow = { id: string; text: string; memory_date: string | null; memory_time: string | null; expires_at: Date | null; version: number; updated_at: Date };
type MemorySource = { id: string; turn: number; text: string; visible_at: Date };
type MemoryChange = { source: MemorySource; target?: string; forget?: boolean; text?: string; date?: string | null; time?: string; until?: string; short?: boolean; reminderOnly?: boolean; rememberAgain?: boolean; preferredName?: string };
const unexpired = '(expires_at is null or expires_at>statement_timestamp())';
const publicFields = 'id,text,memory_date,memory_time,expires_at,version,updated_at';

// 只返回客户端管理记忆所需的字段。
function memoryView(row: MemoryRow & { shared: boolean }): ClientChatMemory {
  return { id: row.id, text: row.text, date: row.memory_date, time: row.memory_time, version: row.version,
    expiresAt: row.expires_at?.toISOString() ?? null, updatedAt: row.updated_at.toISOString(), shared:row.shared };
}

// 去掉标点、空白与全角差异，删除后仅保留用于去重的摘要。
function contentKey(conversationId: string, value: string) {
  const normalized = value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
  return createHash('sha256').update(conversationId + ':' + normalized).digest('hex');
}

// 同一会话的手动管理与异步提取使用同一把事务锁。
async function changeMemories<T>(pool: pg.Pool, id: string, write: (db: pg.PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query('begin');
    await db.query("select pg_advisory_xact_lock(hashtextextended('chat-memory:' || $1,0))", [id]);
    const result = await write(db);
    await db.query('commit');
    return result;
  } catch (error) {
    await db.query('rollback');
    throw error;
  } finally { db.release(); }
}

/** 查询可信账号与角色所对应的记忆所属会话。 */
export async function findChatMemoryConversation(pool: pg.Pool, userId: string, characterId: string) {
  const { rows } = await pool.query<{ id: string }>(
    `select v.id from chat_conversations v where user_id=$1 and character_id=$2 and ${activeChatConversationSql}`,[userId,characterId]);
  return rows[0]?.id;
}

/** 列出当前会话的记忆，私密会话同时包含同一账号和角色的基础记忆。 */
export async function listChatMemories(pool: pg.Pool, userId: string, characterId: string, privateMode?: boolean) {
  const { rows } = await pool.query<MemoryRow & { shared: boolean }>(`
    select memory.*,source.id<>v.id as shared
    from chat_conversations v join chat_conversations source on source.user_id=v.user_id and source.character_id=v.character_id
      and (source.id=v.id or v.is_private is true and not coalesce(source.is_private,false))
    cross join lateral (
      select ${publicFields} from chat_memories where conversation_id=source.id and text is not null and ${unexpired}
      order by updated_at desc,id desc limit $3
    ) memory
    where v.user_id=$1 and v.character_id=$2 and ${activeChatConversationSql}
      and ($4::boolean is null or coalesce(v.is_private,false)=$4)
    order by memory.updated_at desc,memory.id desc
  `,[userId,characterId,capacity,privateMode??null]);
  return rows.map(memoryView);
}

// 保留源消息与内容摘要，清除从前台和模型读取的正文。
async function deleteMemory(db: pg.PoolClient, id: string, memoryId: string, version: number) {
  const deleted = await db.query(`update chat_memories set text=null,memory_date=null,memory_time=null,version=version+1,
    updated_at=statement_timestamp(),changed_at=statement_timestamp()
    where conversation_id=$1 and id=$2 and version=$3 and text is not null`, [id,memoryId,version]);
  if (deleted.rowCount === 1) {
    await db.query(`update chat_openings set status='skipped',reason='MEMORY_CHANGED',finished_at=clock_timestamp()
      where memory_id=$1 and status='queued' and (kind='memory-timed' or (kind='memory-date'
        and user_id=(select user_id from chat_conversations where id=$2)))`,[memoryId,id]);
    // 同时撤销正在生成的旧摘要，避免它在删除或纠正之后写回。
    await db.query(`update chat_conversations set context_summary=null,summary_memory_at=null,
      summary_due_at=case when summary_due_at is not null then clock_timestamp() else null end
      where id=$1`, [id]);
  }
  return deleted;
}

/** 删除本人指定版本的记忆。 */
export function removeChatMemory(pool: pg.Pool, id: string, memoryId: string, version: number) {
  return changeMemories(pool,id,async db => (await deleteMemory(db,id,memoryId,version)).rowCount === 1);
}

// 用本轮短语选出相关小事，也保留少量近期记忆供自然承接。
function memoryTerms(text: string) {
  const value = text.normalize('NFKC').toLowerCase();
  const terms: string[] = value.match(/\p{Script=Latin}{3,}/gu) ?? [];
  for (const phrase of value.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu) ?? []) {
    const chars = Array.from(phrase);
    for (let i=1;i<chars.length;i++) terms.push(chars[i-1]! + chars[i]!);
  }
  return new Set(terms);
}

// 语言切换后仍能识别之前保存的称呼偏好。
function isPreferredNameMemory(text: string) {
  return preferredNameMarkers.some(prefix=>text.startsWith(prefix));
}

/** 读取本轮记忆和修改水位，私密聊天可同时读取普通会话的记忆。 */
export async function readChatMemoryContext(pool: pg.Pool, id: string, sources: readonly MemorySource[], timezone: string | null, includePreferredName: boolean, sharedConversationId?: string | null) {
  const { rows } = await pool.query<{ snapshot: string; memories: Omit<ClientChatMemory,'updatedAt'>[] }>(`
    select statement_timestamp()::text as snapshot,coalesce(json_agg(json_build_object(
      'id',id,'text',text,'date',memory_date,'time',memory_time,'version',version,'shared',shared) order by shared,updated_at desc,id desc),'[]'::json) as memories
    from (values ($1::uuid,false),($3::uuid,true)) source(conversation_id,shared)
    cross join lateral (select ${publicFields} from chat_memories where conversation_id=source.conversation_id and text is not null
      and ${unexpired}
      order by updated_at desc,id desc limit $2) recent`, [id,capacity,sharedConversationId??null]);
  const { snapshot, memories } = rows[0]!;
  const terms = memoryTerms(sources.map(source=>source.text).join(' '));
  const preferredName = includePreferredName ? memories.find(memory=>isPreferredNameMemory(memory.text)) : undefined;
  const ranked = memories.filter(memory=>!isPreferredNameMemory(memory.text))
    .map(memory=>({memory,score:[...memoryTerms(memory.text)].filter(term=>terms.has(term)).length}))
    .sort((a,b)=>b.score-a.score);
  const related = [...ranked.filter(item=>item.score>0).slice(0,6),...ranked.filter(item=>item.score===0).slice(0,2)].map(item=>item.memory);
  return { snapshot, timezone, preferredName, memories: preferredName ? [preferredName,...related] : related };
}

const rememberAgainCue = /记住|記住|重新记|重新記|别忘|別忘|\bremember\b|\bdon't forget\b|覚えて|記憶して|기억해/iu;
const forgetCue = /不要.{0,6}[记記]|别.{0,6}[记記]|別.{0,6}[记記]|忘掉|删除|刪除|(?<!don't )\bforget (?:that|what|my|it|about)\b|\b(?:do not|don't|never) (?:save|remember|keep)\b|忘れて|覚えないで|記憶しないで|잊어|기억하지 마/iu;

/** 从已成功提交的回复保存小事，拒绝过期、小事重复与旧来源恢复。 */
export async function saveChatMemories(pool: pg.Pool, id: string, taskId: string,
  context: Awaited<ReturnType<typeof readChatMemoryContext>>, changes: readonly MemoryChange[], language: ClientLocale) {
  if (!changes.length) return;
  await changeMemories(pool,id,async db => {
    const interveningChange = await db.query('select 1 from chat_memories where conversation_id=$1 and changed_at>=$2::timestamptz limit 1', [id,context.snapshot]);
    if (interveningChange.rowCount) return;
    const { rows } = await db.query<{ count: number }>(`select count(*)::int as count from chat_memories where conversation_id=$1 and text is not null and ${unexpired}`, [id]);
    let count = rows[0]!.count;
    const preferredChange = changes.filter(change=>change.preferredName && !change.forget)
      .sort((a,b)=>b.source.turn-a.source.turn)[0];
    const regularChanges = changes.filter(change=>!change.preferredName || change.forget);
    const selected = preferredChange ? [preferredChange,...regularChanges] : regularChanges;
    for (const change of selected.slice(0,4)) {
      const { source } = change;
      const withdrawnSource = await db.query(`select 1 from chat_memories where conversation_id=$1
        and source_message_id=$2 and changed_at is not null limit 1`, [id,source.id]);
      if (withdrawnSource.rowCount) continue;
      const target = change.preferredName && !change.forget
        ? (context.preferredName?.shared ? undefined : context.preferredName)
        : context.memories.find(memory=>memory.id===change.target && !memory.shared);
      const wantsForget = forgetCue.test(source.text);
      if (change.forget) {
        if (wantsForget && target && (await deleteMemory(db,id,target.id,target.version)).rowCount) count--;
        continue;
      }
      const name = preferredNameText.safeParse(change.preferredName).data;
      if (change.preferredName && (!name || !source.text.normalize('NFKC').toLowerCase().includes(name.normalize('NFKC').toLowerCase()))) continue;
      if (!name && (isPreferredNameMemory(change.text ?? '') || isPreferredNameMemory(target?.text ?? ''))) continue;
      const candidate = memoryText.safeParse(name ? preferredNamePrefixes[language]+name : change.text);
      if (!candidate.success || wantsForget || (change.target && !target)) continue;
      if (name && target && preferredNameMarkers.some(prefix=>target.text===prefix+name)) continue;
      const date = name ? null : memoryDate.safeParse(change.date).data ?? null;
      const time = date?.length === 10 ? memoryTime.safeParse(change.time).data ?? null : null;
      const until = z.iso.date().safeParse(change.until).data;
      const fullDate = date?.length === 10 ? date : undefined;
      const reminder = !!(change.reminderOnly && fullDate);
      const endDay = fullDate && until && until < fullDate ? fullDate : until ?? fullDate;
      let expiresAt: Date | null = null;
      if (!name && date?.length !== 5 && (endDay || change.short || change.reminderOnly)) {
        const { rows: [expiry] } = await db.query<{ at: Date; expired: boolean }>(`
          select at,at<=statement_timestamp() as expired from (select case
            when $4::time is not null then (($5::date+$4::time) at time zone $2)+interval '2 minutes'
            when $1::date is not null then (($1::date+1)::timestamp at time zone $2)
            else $3::timestamptz+interval '72 hours' end as at) expiry
        `,[endDay??null,context.timezone??'Asia/Shanghai',source.visible_at,reminder?time:null,fullDate??null]);
        if (!expiry || expiry.expired) continue;
        expiresAt = expiry.at;
      }
      const key = contentKey(id,candidate.data);
      const duplicates = await db.query<{ id: string; active: boolean }>(`select id,text is not null and content_key=$2 as active from chat_memories
        where conversation_id=$1 and (text is null or ${unexpired} or source_message_id=$3)
          and (content_key=$2 or previous_keys @> array[$2]::text[])`, [id,key,source.id]);
      const restore = !!name || (change.rememberAgain && rememberAgainCue.test(source.text));
      if (duplicates.rows.some(row=>row.id!==target?.id && (row.active || !restore))) continue;
      if (target && (await deleteMemory(db,id,target.id,target.version)).rowCount!==1) continue;
      if (!target && count>=capacity) {
        // 过期事项已释放名额；明确要求记住或确认称呼时可替换最旧的无日期小事。
        if (!restore && !rememberAgainCue.test(source.text)) continue;
        const { rows: [replace] } = await db.query<{ id: string; version: number }>(`
          select id,version from chat_memories where conversation_id=$1 and text is not null
            and ${unexpired} and not (text like any ($2::text[])) and memory_date is null
          order by updated_at,id limit 1
        `, [id,preferredNameMarkers.map(prefix=>prefix+'%')]);
        if (!replace || (await deleteMemory(db,id,replace.id,replace.version)).rowCount!==1) continue;
        count--;
      }
      const memoryId = randomUUID();
      await db.query(`insert into chat_memories (id,conversation_id,text,memory_date,content_key,previous_keys,version,source_message_id,
        source_task_id,source_turn,memory_time,expires_at,reminder_only,updated_at) values ($1,$2,$3,$4,$5,'{}',1,$6,$7,$8,$9,$10,$11,statement_timestamp())`,
      [memoryId,id,candidate.data,date,key,source.id,taskId,source.turn,time,expiresAt,reminder]);
      if (date && time) await scheduleTimedChatMemory(db,memoryId,id,date,time);
      if (!target) count++;
    }
  });
}
