import type { ClientChatMessageType } from '@aip/contracts';
import { summaryTriggerMessages } from '../memory/chat-summary.js';
import { characterInteractionSql } from '../../market/market-access.js';
import { publishedCharacterDescriptionSql } from '../../character/character-publication.js';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { lockCommerceAccount } from '../../commerce/commerce-account.js';
import { activeClientChatForConversationSql, chatUnansweredFailureSql } from '../conversation/chat-rounds.js';
import { activeChatConversationSql } from '../conversation/chat-conversation.js';

type ProactiveJob = { user_id: string; character_id: string | null; kind: string; local_day: string | null;
  memory_id: string | null; memory_version: number | null };
export type ProactiveRole = { id: string; name: string; description: string | null; language: string | null;
  character_region: string | null;
  conversation_id: string; checked_at: string; memory_id: string | null; memory_version: number | null;
  memory_text: string | null; memory_date: string | null; memory_time: string | null };

const userZone = "coalesce((select timezone from user_preferences where user_id=u.id limit 1),'Asia/Shanghai')";
// 判断正常聊天是否仍在等待处理或交付气泡。
export const proactiveConversationReadySql = `v.pending_since is null and not ${activeClientChatForConversationSql}
  and not exists (
    select 1 from chat_messages m join ai_tasks t on t.id=m.task_id
    where m.conversation_id=v.id and m.role='user' and m.part=0 and ${chatUnansweredFailureSql}
  )
  and not exists (select 1 from chat_messages delivery where delivery.conversation_id=v.id and delivery.visible_at>statement_timestamp())`;
const canInteract = `c.status='published' and nullif(c.published_data->>'name','') is not null and ${characterInteractionSql('v.user_id')}`;
const noUnreadProactive = `not exists (
  select 1 from chat_openings o join chat_messages first on first.id=o.id
  join chat_messages m on m.conversation_id=first.conversation_id and m.turn=first.turn and m.role='assistant'
  join chat_conversations prior on prior.id=m.conversation_id and prior.user_id=o.user_id
  where o.user_id=u.id and o.status='sent' and coalesce(prior.is_private,false)=coalesce(v.is_private,false) and (prior.read_through_at is null
    or (m.visible_at,m.id)>(prior.read_through_at,prior.read_through_id))
)`;

/** 当地 06:00 后的首次认证 WS 连接统一登记当日日期提醒或一条回访。 */
export async function scheduleChatReturnVisit(pool: pg.Pool, userId: string) {
  const db = await pool.connect();
  try {
    await db.query('begin');
    await lockCommerceAccount(db,userId);
    const { rows: [scheduled] } = await db.query<{ wake: boolean }>(`
      with local_account as (
        select u.id,${userZone} as zone,statement_timestamp() at time zone ${userZone} as local_now,
          u.created_at at time zone ${userZone} as local_registered_at
        from users u where u.id=$1 and u.status='active'
      ), account as (
        select a.*,a.local_now::date::text as local_day from local_account a
        where a.local_now::time>=time '06:00'
          and not exists (select 1 from chat_openings o where o.user_id=a.id
            and o.kind='return-visit' and o.local_day=a.local_now::date::text)
      ), memories_today as (
        select v.character_id,m.id,m.version,m.memory_time
        from account a join chat_conversations v on v.user_id=a.id
        join characters c on c.id=v.character_id
        join chat_memories m on m.conversation_id=v.id and m.text is not null and (m.expires_at is null or m.expires_at>statement_timestamp())
          and m.memory_date in (a.local_day,right(a.local_day,5))
        where ${canInteract} and ${activeChatConversationSql}
      ), visit as (
        insert into chat_openings (id,user_id,kind,status,reason,local_day,due_at,expires_at,finished_at)
        select $2,a.id,'return-visit',case when memories.present then 'skipped' else 'queued' end,
          case when memories.present then 'DAY_MEMORIES_PRESENT' end,a.local_day,
          statement_timestamp(),statement_timestamp()+interval '2 minutes',
          case when memories.present then statement_timestamp() end
        from account a cross join (select exists (select 1 from memories_today) as present) memories
        where memories.present or (a.local_registered_at::date<a.local_now::date
          and exists (select 1 from chat_conversations v where v.user_id=a.id and v.started_at is not null))
        returning user_id,status
      ), date_jobs as (
        insert into chat_openings (id,user_id,character_id,kind,status,memory_id,memory_version,local_day,due_at,expires_at)
        select gen_random_uuid(),a.id,m.character_id,'memory-date','queued',m.id,m.version,a.local_day,
          statement_timestamp(),((a.local_now::date+1)::timestamp at time zone a.zone)
        from visit join account a on a.id=visit.user_id cross join memories_today m
        where m.memory_time is null
        returning id
      )
      select exists (select 1 from date_jobs) or exists (select 1 from visit where status='queued') as wake
    `,[userId,randomUUID()]);
    await db.query('commit');
    return scheduled?.wake ?? false;
  } catch (error) {
    await db.query('rollback');
    throw error;
  } finally { db.release(); }
}

/** 保存带明确时刻的记忆时，在同一事务登记该时间的一次提醒。 */
export async function scheduleTimedChatMemory(db: pg.PoolClient, memoryId: string, conversationId: string, date: string, time: string) {
  await db.query(`
    with target as (
      select v.user_id,v.character_id,${userZone} as zone,($4::date+$5::time) as local_due
      from chat_conversations v join users u on u.id=v.user_id where v.id=$3
    ), schedule as (
      select *,local_due at time zone zone as due_at from target
    )
    insert into chat_openings (id,user_id,character_id,kind,status,memory_id,memory_version,local_day,due_at,expires_at)
    select $1,user_id,character_id,'memory-timed','queued',$2,1,$4::date::text,due_at,due_at+interval '2 minutes'
    from schedule where due_at>statement_timestamp() and due_at at time zone zone=local_due
  `,[randomUUID(),memoryId,conversationId,date,time]);
}

/** 按任务读取指定记忆，或从当前可互动且聊过的角色中随机选一位。 */
export async function selectProactiveRole(db: pg.PoolClient, job: ProactiveJob) {
  return (await db.query<ProactiveRole>(`
    select c.id,c.published_data->>'name' as name,${publishedCharacterDescriptionSql('preference.language')} as description,
      c.published_data->>'countryRegion' as character_region,v.id as conversation_id,preference.language,
      statement_timestamp()::text as checked_at,
      memory.id as memory_id,memory.version as memory_version,memory.text as memory_text,
      memory.memory_date,memory.memory_time
    from chat_conversations v join characters c on c.id=v.character_id join users u on u.id=v.user_id and u.status='active'
    left join lateral (select language from user_preferences where user_id=u.id limit 1) preference on true
    left join chat_memories memory on memory.conversation_id=v.id and memory.id=$3 and memory.version=$5
      and memory.text is not null and (memory.expires_at is null or memory.expires_at>statement_timestamp())
    where v.user_id=$1 and ${canInteract} and ${proactiveConversationReadySql} and (
      $6='memory-timed' and c.id=$4 and memory.id is not null and memory.memory_time is not null
      or $6='memory-date' and c.id=$4 and memory.id is not null and memory.memory_time is null
      or $6='return-visit' and v.started_at is not null and ${activeChatConversationSql} and ${noUnreadProactive}
    )
      and ($6='memory-timed' or (statement_timestamp() at time zone ${userZone})::date::text=$2)
    order by random() limit 1
  `,[job.user_id,job.local_day,job.memory_id,job.character_id,job.memory_version,job.kind])).rows[0];
}

/** 在交付前重新验证关系、待回复状态、回访日期和记忆版本。 */
export async function validateProactiveRole(db: pg.PoolClient, job: ProactiveJob, role: ProactiveRole) {
  const valid = await db.query(`
    select 1 from chat_conversations v join characters c on c.id=v.character_id
    join users u on u.id=v.user_id and u.status='active'
    where v.id=$1 and v.user_id=$2 and c.id=$3 and ${canInteract} and ${proactiveConversationReadySql}
      and ($4='memory-timed' or (statement_timestamp() at time zone ${userZone})::date::text=$5)
      and ($4<>'return-visit' or (${activeChatConversationSql} and ${noUnreadProactive}))
      and not exists (select 1 from chat_messages m where m.conversation_id=v.id and m.visible_at>$6::timestamptz)
      and ($4<>'return-visit' or not exists (
        select 1 from chat_memories m where m.conversation_id=v.id and m.changed_at>$6::timestamptz
      ))
    for share of c,u
  `,[role.conversation_id,job.user_id,role.id,job.kind,job.local_day,role.checked_at]);
  if (valid.rowCount !== 1) return false;
  if (!role.memory_id) return true;
  const memory = await db.query(`
    select 1 from chat_memories where id=$1 and conversation_id=$2 and version=$3 and text is not null and (expires_at is null or expires_at>clock_timestamp()) for share
  `,[role.memory_id,role.conversation_id,role.memory_version]);
  return memory.rowCount === 1;
}

/** 读取主动消息所在会话最近可见的气泡及媒体状态，排除拍照操作和已撤回的记忆来源。 */
export async function readProactiveMessages(pool: pg.Pool, conversationId: string) {
  const { rows } = await pool.query<{
    id:string; role:'assistant'|'user'; type:ClientChatMessageType; text:string; turn:number; visible_at:Date; status:string|null;
  }>(`
    select m.id,m.role,coalesce(m.type,'text') as type,m.text,m.turn,m.visible_at,coalesce(p.status,v.status) as status
    from chat_messages m left join chat_photos p on m.type='image' and p.id=m.id
    left join chat_voices v on m.type='audio' and v.id=m.id
    where m.conversation_id=$1 and m.visible_at<=statement_timestamp() and m.type is distinct from 'photo-action'
      and not exists (select 1 from chat_memories withdrawn where withdrawn.conversation_id=m.conversation_id
        and withdrawn.changed_at is not null and (withdrawn.source_message_id=m.id
          or m.role='assistant' and withdrawn.source_task_id=m.task_id))
    order by m.visible_at desc,m.turn desc,m.part desc,m.id desc limit $2
  `,[conversationId,summaryTriggerMessages]);
  return rows.reverse();
}
