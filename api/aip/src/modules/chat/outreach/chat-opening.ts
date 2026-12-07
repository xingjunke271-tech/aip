import { characterInteractionSql } from '../../market/market-access.js';
import { publishedCharacterDescriptionSql } from '../../character/character-publication.js';
import { randomInt, randomUUID } from 'node:crypto';
import type pg from 'pg';
import { defaultLimits } from '../../ai/text/ai-service.js';
import { runTrackedText } from '../../ai/text/tracked-text.js';
import { OpenAIError } from '../../ai/providers/openai.js';
import { lockCommerceAccount } from '../../commerce/commerce-account.js';
import { proactiveConversationReadySql,readProactiveMessages,selectProactiveRole,validateProactiveRole,type ProactiveRole } from './chat-proactive.js';
import type { ClientLocale } from '@aip/contracts';
import affinityStages from '@aip/contracts/affinity-stages.json' with { type: 'json' };
import { buildClientChatPrompt } from '../reply/chat-prompt.js';
import { parseChatXmlOutput } from '../reply/chat-xml.js';
import { readChatReplyTypes } from '../reply/chat-media-access.js';
import { saveChatBubbles } from '../reply/chat-delivery.js';
import { chatMemoryChangeSql } from '../memory/chat-summary.js';
import { readChatMemoryContext } from '../memory/chat-memory.js';
import { affinityView } from '../relationship/chat-affinity.js';
import { activeChatConversationSql } from '../conversation/chat-conversation.js';

export const CHAT_OPENING_CHANNEL = 'aip:chat:opening-message';
type OpeningKind = 'first-open' | 'private-first-open' | 'onboarding-first' | 'onboarding-second' | 'return-visit' | 'memory-date' | 'memory-timed';
type Opening = { id: string; user_id: string; character_id: string | null; kind: OpeningKind; lease_until: Date;
  local_day: string | null; memory_id: string | null; memory_version: number | null };
type FirstRole = { id: string; description: string | null; language: string | null; character_region: string | null };

const noMessages = (privateMode:string) => `not exists (
  select 1 from chat_conversations v join chat_messages m on m.conversation_id=v.id
  where v.user_id=$1 and v.character_id=c.id and coalesce(v.is_private,false)=${privateMode}
)`;
const roleAvailable = `c.status='published' and nullif(c.published_data->>'name','') is not null`;
const onboardingRole = `c.private_owner_id is null and c.published_data->>'gender'=case (
  select p.gender from user_profiles p where p.user_id=$1
) when '男' then '女' when '女' then '男' end`;
const hasAccount = "exists (select 1 from users where id=$1 and status='active')";

async function insertOpening(db: pg.PoolClient, userId: string, kind: OpeningKind, characterId: string | null, delay: number) {
  await db.query(`
    insert into chat_openings (id,user_id,kind,character_id,status,due_at,expires_at)
    values ($1,$2,$3,$4,'queued',statement_timestamp()+make_interval(secs=>$5::int),
      statement_timestamp()+make_interval(secs=>$5::int+120))
  `,[randomUUID(),userId,kind,characterId,delay]);
}

/** 打开或创建会话，并在角色在线时登记一次页面开场。 */
export async function openChatConversation(pool: pg.Pool, userId: string, characterId: string, online: boolean) {
  const db = await pool.connect();
  try {
    await db.query('begin');
    await lockCommerceAccount(db,userId);
    const {rows:[scope]}=await db.query<{conversation_id:string|null;name:string;is_private:boolean}>(`
      select v.id as conversation_id,c.published_data->>'name' as name,coalesce(v.is_private,false) as is_private
      from characters c
      left join chat_conversations v on v.user_id=$1 and v.character_id=c.id and ${activeChatConversationSql}
      where c.id=$2 and ${roleAvailable} and ${hasAccount} and ${characterInteractionSql('$1')} for share of c
    `,[userId,characterId]);
    if (scope && !scope.conversation_id) {
      await db.query('insert into chat_conversations (id,user_id,character_id,character_name) values ($1,$2,$3,$4)',
        [randomUUID(),userId,characterId,scope.name]);
    }
    const kind=scope?.is_private ? 'private-first-open' : 'first-open';
    const scheduled=online && !!scope && (await db.query(`
      select 1 from characters c where c.id=$2 and ${noMessages('$3')}
        and not exists (select 1 from chat_openings o where o.user_id=$1 and o.character_id=c.id
          and (o.kind='private-first-open')=$3)
    `,[userId,characterId,scope.is_private])).rowCount===1;
    if (scheduled) await insertOpening(db,userId,kind,characterId,0);
    await db.query('commit');
    return {opened:!!scope,scheduled};
  } catch (error) {
    await db.query('rollback');
    throw error;
  } finally { db.release(); }
}

/** 在首次保存性别的事务中登记首轮问候，账号锁由资料入口持有。 */
export async function scheduleOnboardingFirst(db: pg.PoolClient, userId: string) {
  const previous = await db.query("select 1 from chat_openings where user_id=$1 and kind='onboarding-first' limit 1",[userId]);
  if (previous.rowCount) return false;
  await insertOpening(db,userId,'onboarding-first',null,randomInt(2,11));
  return true;
}

/** 首轮消息被会话已读游标覆盖时，在同一账号锁内登记第二轮。 */
export async function scheduleOnboardingSecond(db: pg.PoolClient, userId: string, conversationId: string) {
  const firstRead = await db.query(`
    select 1 from chat_openings o
    join chat_messages m on m.id=o.id and m.role='assistant'
    join chat_conversations v on v.id=m.conversation_id and v.user_id=o.user_id and v.character_id=o.character_id
    where o.user_id=$1 and o.kind='onboarding-first' and o.status='sent' and v.id=$2
      and (v.read_through_at,v.read_through_id)>=(m.visible_at,m.id)
      and not exists (select 1 from chat_messages part where part.conversation_id=v.id and part.turn=m.turn
        and part.role='assistant' and (part.visible_at,part.id)>(v.read_through_at,v.read_through_id))
      and not exists (select 1 from chat_openings s where s.user_id=$1 and s.kind='onboarding-second')
    limit 1
  `,[userId,conversationId]);
  if (!firstRead.rowCount) return false;
  await insertOpening(db,userId,'onboarding-second',null,randomInt(2,11));
  return true;
}

/** 清理失效或中断的开场，领取一次执行资格并计算下次唤醒时间。 */
export async function claimChatOpening(pool: pg.Pool, canGenerate: boolean) {
  const { rows: [schedule] } = await pool.query<{ next: Date | null; due: boolean; expired: boolean }>(`
    select
      least(
        (select min(due_at) from chat_openings where status='queued' and due_at>now()),
        (select min(expires_at) from chat_openings where status='queued'),
        (select min(lease_until) from chat_openings where status='running')
      ) as next,
      exists (select 1 from chat_openings where status='queued' and due_at<=now()) as due,
      (exists (select 1 from chat_openings where status='queued' and expires_at<=now())
        or exists (select 1 from chat_openings where status='running' and lease_until<=now())) as expired
  `);
  if (!schedule || !schedule.expired && (!schedule.due || !canGenerate)) {
    return { job: undefined, next: schedule?.next };
  }
  const db = await pool.connect();
  try {
    await db.query('begin');
    await db.query("select pg_advisory_xact_lock(hashtextextended('ai-execution:chat',0))");
    await db.query(`
      update chat_openings set status='failed',finished_at=now(),
        reason=case when status='queued' then 'OPENING_EXPIRED' else 'OPENING_EXECUTION_EXPIRED' end
      where (status='queued' and expires_at<=now()) or (status='running' and lease_until<=now())
    `);
    let job: Opening | undefined;
    if (canGenerate) {
      const limits = (await db.query("select limits from ai_settings where id='chat'")).rows[0]?.limits ?? defaultLimits;
      // 优先让出已有的正常任务，开场只使用基础并发且全局最多一个。
      const { rows: [slot] } = await db.query(`
        select count(*) filter(where queue_priority>=10)::int as ordinary,count(*)::int as total
        from ai_tasks where queue_scope='chat' and lease_until>now()
      `);
      if (slot.ordinary < limits.concurrency && slot.total < limits.concurrency + limits.extraConcurrency) {
        job = (await db.query<Opening>(`
          with candidate as (
            select o.id from chat_openings o where o.status='queued' and o.due_at<=now() and o.expires_at>now()
              and not exists (select 1 from chat_openings where status='running')
              and not exists (select 1 from ai_tasks where queue_scope='chat' and status='queued'
                and (deadline_at is null or deadline_at>now()))
              and (o.kind<>'memory-date' or not exists (
                select 1 from chat_conversations v join chat_memories m on m.conversation_id=v.id and m.id=o.memory_id
                where v.user_id=o.user_id and v.character_id=o.character_id
                  and not (${proactiveConversationReadySql})
              ))
            order by case o.kind when 'memory-timed' then 0 when 'memory-date' then 1 else 2 end,o.due_at,o.id
            limit 1 for update of o skip locked
          )
          update chat_openings o set status='running',lease_until=least(o.expires_at,now()+interval '40 seconds')
          from candidate where o.id=candidate.id
          returning o.id,o.user_id,o.character_id,o.kind,o.lease_until,o.local_day,o.memory_id,o.memory_version
        `)).rows[0];
      }
    }
    const next = (await db.query<{ at: Date | null }>(`
      select min(at) as at from (
        select min(due_at) as at from chat_openings where status='queued' and due_at>now()
        union all select min(expires_at) from chat_openings where status='queued'
        union all select min(lease_until) from chat_openings where status='running'
      ) deadlines
    `)).rows[0]?.at;
    await db.query('commit');
    return { job, next };
  } catch (error) {
    await db.query('rollback');
    throw error;
  } finally { db.release(); }
}

async function finishOpening(db: Pick<pg.Pool,'query'>, job: Opening, status: 'skipped' | 'failed', reason: string) {
  await db.query(`
    update chat_openings set status=$2,reason=$3,finished_at=clock_timestamp() where id=$1 and status='running'
  `,[job.id,status,reason]);
}

async function pickOpeningRole(pool: pg.Pool, job: Opening): Promise<FirstRole | ProactiveRole | undefined> {
  const db = await pool.connect();
  try {
    await db.query('begin');
    await lockCommerceAccount(db,job.user_id);
    const role = job.kind === 'return-visit' || job.kind === 'memory-date' || job.kind === 'memory-timed' ? await selectProactiveRole(db,job)
      : (await db.query<FirstRole>(`
      select c.id,${publishedCharacterDescriptionSql('preference.language')} as description,
        c.published_data->>'countryRegion' as character_region,preference.language
      from characters c
      left join (select language from user_preferences where user_id=$1 limit 1) preference on true
      where ${roleAvailable} and ${hasAccount} and ${noMessages('$3')}
        and ${characterInteractionSql('$1')}
        and ($2::uuid is null and ${onboardingRole}
          and not exists (select 1 from chat_openings o where o.user_id=$1 and o.character_id=c.id and o.kind<>'private-first-open')
          or c.id=$2)
      order by random() limit 1
    `,[job.user_id,job.character_id,job.kind==='private-first-open'])).rows[0];
    if (!role) await finishOpening(db,job,'skipped',job.character_id ? 'OPENING_CONVERSATION_UNAVAILABLE' : 'OPENING_NO_CANDIDATE');
    const selected = role && await db.query(`
      update chat_openings set character_id=$2,memory_id=$3,memory_version=$4
      where id=$1 and status='running' and lease_until>clock_timestamp()
    `,[job.id,role.id,'memory_id' in role ? role.memory_id : null,'memory_version' in role ? role.memory_version : null]);
    await db.query('commit');
    return selected && selected.rowCount === 1 ? role : undefined;
  } catch (error) {
    await db.query('rollback');
    throw error;
  } finally { db.release(); }
}

async function saveOpeningMessage(pool: pg.Pool, job: Opening, target: FirstRole | ProactiveRole, replies: ReturnType<typeof parseChatXmlOutput>, language:ClientLocale, allowAudio:boolean) {
  const db = await pool.connect();
  try {
    await db.query('begin');
    await lockCommerceAccount(db,job.user_id);
    const recurring = 'conversation_id' in target;
    if (recurring) await db.query("select pg_advisory_xact_lock(hashtextextended('ai-admission:chat',0))");
    const role = recurring ? (await validateProactiveRole(db,job,target) ? target : undefined) : (await db.query<{ name: string }>(`
      select c.published_data->>'name' as name from characters c join users u on u.id=$1 and u.status='active'
      where c.id=$2 and ${roleAvailable} and ${noMessages('$4')}
        and ${characterInteractionSql('$1')}
        and ($3 in ('first-open','private-first-open') or (${onboardingRole})) for share of c,u
    `,[job.user_id,target.id,job.kind,job.kind==='private-first-open'])).rows[0];
    if (!role) {
      await finishOpening(db,job,'skipped','OPENING_CONVERSATION_UNAVAILABLE');
      await db.query('commit');
      return false;
    }
    // 与语言设置共用账号锁，避免切换语言后再写入旧语言消息。
    const {rows:[preference]}=await db.query<Pick<FirstRole,'language'|'description'>>(`
      select preference.language,${publishedCharacterDescriptionSql('preference.language')} as description
      from characters c left join (select language from user_preferences where user_id=$1 limit 1) preference on true
      where c.id=$2
    `,[job.user_id,target.id]);
    if (preference && preference.language!==target.language) {
      await db.query('commit');
      return preference;
    }
    const finished = await db.query(`
      update chat_openings set status='sent',finished_at=clock_timestamp()
      where id=$1 and status='running' and lease_until>clock_timestamp() returning to_json(finished_at) as sent_at
    `,[job.id]);
    if (finished.rowCount !== 1) { await db.query('rollback'); return false; }
    if (job.memory_id) {
      await db.query(`update chat_memories set expires_at=clock_timestamp()
        where id=$1 and version=$2 and reminder_only is true`,[job.memory_id,job.memory_version]);
    }
    const privateMode=job.kind==='private-first-open';
    const existing = recurring ? {id:target.conversation_id} : (await db.query<{id:string}>(
      'select id from chat_conversations where user_id=$1 and character_id=$2 and coalesce(is_private,false)=$3',
      [job.user_id,target.id,privateMode])).rows[0];
    const conversationId = existing?.id ?? randomUUID();
    if (!existing) await db.query('insert into chat_conversations (id,user_id,character_id,character_name,is_private) values ($1,$2,$3,$4,$5)',
      [conversationId,job.user_id,target.id,role.name,privateMode]);
    else await db.query('update chat_conversations set updated_at=now() where id=$1',[conversationId]);
    // 首次开场保留第零轮，回访和提醒占用独立位置供后续对话引用。
    const turn = recurring ? (await db.query<{ turn: number }>(`
      select coalesce(max(turn),0)+1 as turn from chat_messages where conversation_id=$1
    `,[conversationId])).rows[0]!.turn : 0;
    const mediaTasks=await saveChatBubbles(db,{user:job.user_id,character:target.id,conversation:conversationId,turn,
      language,firstPart:recurring?0:1,firstId:job.id},replies,finished.rows[0].sent_at,allowAudio,false);
    await db.query('commit');
    return {mediaTasks};
  } catch (error) {
    await db.query('rollback');
    throw error;
  } finally { db.release(); }
}

/** 通过统一文本通道生成站内主动消息，并在落库前重新检查资格。 */
export async function deliverChatOpening(pool: pg.Pool, job: Opening, stop: AbortSignal, readOnline: () => Promise<boolean>) {
  const signal = AbortSignal.any([stop,AbortSignal.timeout(Math.max(1,Math.min(35000,job.lease_until.getTime()-Date.now())))]);
  try {
    signal.throwIfAborted();
    if (!await readOnline()) { await finishOpening(pool,job,'skipped','OPENING_OFFLINE'); return false; }
    const role = await pickOpeningRole(pool,job);
    if (!role) return false;
    let preference:Pick<FirstRole,'language'|'description'>=role;
    const recurring = 'conversation_id' in role;
    const purpose = recurring
      ? role.memory_text ? '自然关心本次提醒事项，只使用已确认的事实。' : '主动找熟悉的用户聊一两句，可以承接旧话题或分享近况。'
      : '这是你们在这个会话的第一次聊天，自然打个招呼。';
    for (const taskId of [job.id,randomUUID()]) {
      signal.throwIfAborted();
      const language=(preference.language ?? 'zh-CN') as ClientLocale;
      const {rows:[context]}=await pool.query(`
        select v.id,v.is_private,v.context_summary,
          v.summary_memory_at is not distinct from ${chatMemoryChangeSql} as summary_current,
          a.value,a.highest,c.private_owner_id is not null as private_role,p.nickname,p.gender,up.timezone,
          (select b.id from chat_conversations b where v.is_private and b.user_id=v.user_id and b.character_id=v.character_id
            and not coalesce(b.is_private,false) limit 1) as shared_id
        from characters c left join chat_conversations v on v.character_id=c.id and v.user_id=$1
          and (case when $3::uuid is not null then v.id=$3 else coalesce(v.is_private,false)=$4 end)
        left join character_affinities a on a.character_id=c.id and a.user_id=$1
        left join user_profiles p on p.user_id=$1 left join user_preferences up on up.user_id=$1 where c.id=$2
      `,[job.user_id,role.id,recurring?role.conversation_id:null,job.kind==='private-first-open']);
      const affinity=affinityView(context.value??0,context.highest??0,context.private_role);
      const privateMode=context.is_private===true || job.kind==='private-first-open';
      const [recent,replyTypes]=await Promise.all([
        context.id ? readProactiveMessages(pool,context.id) : [],
        readChatReplyTypes(pool,job.user_id,role.id,affinity.highest,privateMode),
      ]);
      const memory=context.id ? await readChatMemoryContext(pool,context.id,recent.filter(m=>m.role==='user'),
        context.timezone,affinity.stage>=2,context.shared_id) : undefined;
      const reminder=recurring && role.memory_id && role.memory_text
        ? {id:role.memory_id,text:role.memory_text,date:role.memory_date,time:role.memory_time} : undefined;
      const prompt=buildClientChatPrompt({
        proactive:{kind:job.kind,purpose},privateMode,character:preference.description??'',
        language,characterRegion:role.character_region,relationshipStage:affinityStages[affinity.stage-1]!,
        userProfile:{nickname:context.nickname,gender:context.gender},replyTypes,voiceReplyRequired:false,
        timing:{now:new Date(),timezone:context.timezone,oldestInputAt:null},
        summary:context.summary_current ? context.context_summary : undefined,
        memories:memory?.memories,reminder,
        messages:recent.map(m=>({...m,sentAt:m.visible_at.toISOString(),replied:true})),
      });
      const replies=await runTrackedText(pool,{id:taskId,kind:'chat-opening',deadline:job.lease_until},
        prompt,signal,output=>parseChatXmlOutput(output,replyTypes));
      signal.throwIfAborted();
      if (!await readOnline()) { await finishOpening(pool,job,'skipped','OPENING_OFFLINE'); return false; }
      signal.throwIfAborted();
      const delivered=await saveOpeningMessage(pool,job,{...role,...preference},replies,language,replyTypes.includes('audio'));
      if(!delivered || 'mediaTasks' in delivered)return delivered;
      preference=delivered;
    }
    await finishOpening(pool,job,'skipped','OPENING_LANGUAGE_CHANGED');
    return false;
  } catch (error) {
    const reason = stop.aborted ? 'OPENING_WORKER_STOPPED' : signal.aborted ? 'OPENING_TIMEOUT'
      : error instanceof OpenAIError ? error.code : 'OPENING_EXECUTION_FAILED';
    await finishOpening(pool,job,'failed',reason);
    console.error(JSON.stringify({ event:'chat_opening_failed',id:job.id,reason }));
    return false;
  }
}
