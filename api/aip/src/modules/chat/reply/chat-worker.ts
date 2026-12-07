import { lockChatWrite } from '../conversation/chat-conversation.js';
import { characterInteractionSql } from '../../market/market-access.js';
import { publishedCharacterDescriptionSql } from '../../character/character-publication.js';
import { chatTaskMetrics } from './chat-task-metrics.js';
import type pg from 'pg';
import { saveChatBubbles } from './chat-delivery.js';
import { z } from 'zod';
import type { ClientChatMessageType, ClientLocale } from '@aip/contracts';
import affinityStages from '@aip/contracts/affinity-stages.json' with { type: 'json' };
import { generateRoutedText } from '../../ai/text/ai-service.js';
import { OpenAIError } from '../../ai/providers/openai.js';
import { completeOwnedAITask, recordRunningAITaskModel, type ClaimedTask } from '../../ai/tasks/task-concurrency.js';
import { buildClientChatPrompt } from './chat-prompt.js';
import { parseChatXmlOutput } from './chat-xml.js';
import { affinityView, type ChatAffinityScore } from '../relationship/chat-affinity.js';
import { freezeClientChatInputs } from './chat-pending.js';
import { readChatMemoryContext, saveChatMemories } from '../memory/chat-memory.js';
import { chatMemoryChangeSql, chatSummaryMessagesSql, summaryTriggerMessages } from '../memory/chat-summary.js';
import { consumeChatAllowance, lockCommerceAccount, readChatAllowance, readClientChatRouting } from '../../commerce/commerce-account.js';
import { readChatReplyTypes } from './chat-media-access.js';

export const clientChatJob = z.object({ conversationId: z.uuid(), turn: z.number().int().positive(), language: z.enum(['zh-CN','zh-TW','en','ja','ko']),
  recoveryOf: z.uuid().optional(), retryOf: z.uuid().optional(), retryMessageId: z.uuid().optional() }).strict();
const characterProfileSchema = z.string().trim().max(64000);
const contextBudget = 12000;
// 预留礼物和图片气泡的查询空间，最终原文仍受字符预算限制。
const contextMessageLimit = summaryTriggerMessages * 2;
type HistoryMessage = { id: string; role: 'user' | 'assistant'; type: ClientChatMessageType; text: string; turn: number; part: number; visible_at: Date; replied: boolean | null };

// 优先保留本轮输入，按实际发送时间还原选中的对话。
function recentMessages(rows: HistoryMessage[]) {
  const selected: typeof rows = [];
  let remaining = contextBudget;
  for (const row of rows) {
    if (row.text.length > remaining) break;
    selected.push(row);
    remaining -= row.text.length;
  }
  return selected.sort((a,b)=>a.visible_at.getTime()-b.visible_at.getTime() || a.turn-b.turn || a.part-b.part);
}

/** 处理真实用户的文字任务，在同一事务保存回复气泡和任务结果。 */
export async function processClientChat(task: ClaimedTask, pool: pg.Pool, cancelSignal: AbortSignal, generate = generateRoutedText,
  onState?: (event: 'preparing' | 'inputs-accepted' | 'model-selected') => void) {
  const queued = clientChatJob.parse(task.input);
  cancelSignal.throwIfAborted();
  onState?.('preparing');
  const fresh = task.chat_round_id
    ? await freezeClientChatInputs(pool,queued.conversationId,task.id,task.chat_round_id,task.lease_token)
    : undefined;
  const job = { ...queued, ...fresh };
  if (fresh && fresh.turn !== queued.turn) onState?.('inputs-accepted');
  const source = (await pool.query<{
    user_id:string; user_nickname:string | null; user_gender:string | null;
    character_id:string; character_profile:unknown; character_region:string | null;
    oldest_input_at:Date | null; timezone:string | null; value:number; highest:number; private_role:boolean; is_private:boolean | null;
    summary:string | null; summary_through_turn:number | null; summary_current:boolean;
    summary_through_at:string|null; summary_through_id:string|null;
    shared_conversation_id:string | null;
  }>(`
    select v.user_id,v.character_id,${publishedCharacterDescriptionSql('$4::text')} as character_profile,
      c.published_data->>'countryRegion' as character_region,
      profile.nickname as user_nickname,profile.gender as user_gender,
      v.context_summary as summary,v.summary_through_turn,v.is_private,
      v.summary_through_at::text as summary_through_at,v.summary_through_id,
      (v.summary_memory_at is not distinct from ${chatMemoryChangeSql}
        and (v.summary_through_turn is null or v.summary_through_turn<$3)) as summary_current,
      (select n.id from chat_conversations n where v.is_private is true and n.user_id=v.user_id
        and n.character_id=v.character_id and not coalesce(n.is_private,false) limit 1) as shared_conversation_id,
      coalesce(a.value,0) as value,
      coalesce(a.highest,0) as highest,(c.private_owner_id is not null) as private_role,
      (select min(m.visible_at) from chat_messages m where m.task_id=$2 and m.conversation_id=v.id
        and m.role='user' and m.part=0 and m.visible_at<=statement_timestamp()) as oldest_input_at,
      coalesce((select p.timezone from user_preferences p where p.user_id=v.user_id limit 1),'Asia/Shanghai') as timezone
    from chat_conversations v
    join users u on u.id=v.user_id and u.status='active'
    join characters c on c.id=v.character_id and c.status='published'
      and ${characterInteractionSql('v.user_id')}
    left join character_affinities a on a.user_id=v.user_id and a.character_id=v.character_id
    left join lateral (select p.nickname,p.gender from user_profiles p where p.user_id=v.user_id limit 1) profile on true
    where v.id=$1
  `, [job.conversationId,task.id,job.turn,job.language])).rows[0];
  if (!source) throw new OpenAIError('CHAT_INTERACTION_UNAVAILABLE',409,'会话已不可互动');
  const characterProfile = characterProfileSchema.parse(source.character_profile);
  const quota=await readChatAllowance(pool,source.user_id);
  if (!quota.checkIn && !quota.daily && !quota.permanent) throw new OpenAIError('CHAT_QUOTA_EMPTY',409,'聊天额度不足');
  const routing = await readClientChatRouting(pool,source.user_id);
  const history = (await pool.query<HistoryMessage>(`
    with context_messages as (
      select m.id,m.role,coalesce(m.type,'text') as type,m.text,m.turn,m.part,m.visible_at,
        coalesce(m.task_id=$3 and m.role='user' and m.part=0,false) as task_input,
        case when m.role='user' then exists (
          select 1 from chat_messages reply
          where reply.conversation_id=m.conversation_id and reply.role='assistant' and reply.visible_at<=now()
            and (reply.task_id=m.task_id or reply.reply_round_id=m.reply_round_id)
        ) end as replied
      from chat_messages m where m.conversation_id=$1 and m.turn<=$2 and m.visible_at<=now()
        and m.type is distinct from 'photo-action'
        and (
          (($4::int is null or m.turn>$4) and ($5::timestamptz is null or (m.visible_at,m.id)>($5,$6::uuid)))
          or (m.task_id=$3 and m.role='user' and m.part=0)
        )
        and not exists (select 1 from chat_memories k where k.conversation_id=m.conversation_id
          and k.changed_at is not null and k.source_message_id=m.id)
        and (m.role='user' or not exists (select 1 from chat_memories k where k.conversation_id=m.conversation_id
          and k.changed_at is not null and k.source_task_id=m.task_id))
    )
    select id,role,type,text,turn,part,visible_at,replied from context_messages
    where task_input or replied or role='assistant'
    order by task_input desc,visible_at desc,id desc limit $7
    `,
    [job.conversationId,job.turn,task.id,source.summary_current ? source.summary_through_turn : null,
      source.summary_current ? source.summary_through_at : null,source.summary_current ? source.summary_through_id : null,
      contextMessageLimit],
  )).rows;
  const messages = recentMessages(history);
  const unanswered = messages.filter(message => message.role === 'user' && message.replied === false);
  if (!unanswered.length) throw new Error('CHAT_MESSAGE_MISSING');
  const signal = AbortSignal.any([cancelSignal, AbortSignal.timeout(Math.max(1, Math.min(90000, new Date(task.deadline_at).getTime() - Date.now())))]);
  signal.throwIfAborted();
  const currentAffinity=affinityView(source?.value,source?.highest,source?.private_role);
  const replyTypes=await readChatReplyTypes(pool,source.user_id,source.character_id,currentAffinity.highest,source.is_private===true);
  const voiceReplyRequired=replyTypes.includes('audio')&&unanswered.some(message=>message.type==='audio');
  const relationshipStage = affinityStages[currentAffinity.stage - 1]!;
  const canUsePreferredName = relationshipStage.id >= 2;
  const memorySources = unanswered.filter(message=>message.type==='text'||message.type==='audio');
  const memoryContext = await readChatMemoryContext(pool,job.conversationId,memorySources,source.timezone,canUsePreferredName,source.shared_conversation_id).catch(()=>{
    console.error(JSON.stringify({ event:'chat_memory_context_failed', taskId:task.id }));
    return undefined;
  });
  const prompt = buildClientChatPrompt({
    privateMode: source.is_private === true,
    character: characterProfile, characterRegion: source.character_region,
    userProfile: { nickname:source.user_nickname, gender:source.user_gender },
    language: job.language, relationshipStage, replyTypes, voiceReplyRequired,
    summary: source.summary_current ? source.summary ?? undefined : undefined,
    memories: memoryContext?.memories,
    messages: messages.map(message => ({ ...message, sentAt: message.visible_at.toISOString() })),
    timing: { now: new Date(), oldestInputAt: source?.oldest_input_at ?? null, timezone: source?.timezone ?? null },
  });
  const result = await generate(pool, prompt, signal, undefined, undefined, routing?.member ? undefined : { modelId:routing?.ordinaryModelId ?? null }, async model => {
    await recordRunningAITaskModel(pool,task,model);
    onState?.('model-selected');
  });
  const modelFinishedAt=new Date();
  cancelSignal.throwIfAborted();
  let parsed: ReturnType<typeof parseChatXmlOutput>;
  let affinityScore: ChatAffinityScore | undefined;
  // 按本轮可交付类型解析；即使提示词要求语音，也交付可用的单张图片，不再校验模型是否照提示词作答。
  try {
    parsed=parseChatXmlOutput(result.text,replyTypes,score=>{affinityScore=score?.units ? score : undefined;});
  } catch (error) {
    if (error instanceof OpenAIError) Object.assign(error, { attempts: result.attempts });
    throw error;
  }
  const memoryChanges = parsed.flatMap(reply=>{
    if (reply.type==='image') return [];
    const preferredName = canUsePreferredName ? reply.preferredName : undefined;
    if (!reply.memory && !reply.forgetMemory && !preferredName) return [];
    const turn = reply.memorySource ?? reply.replyTo;
    const source = turn===undefined && memorySources.length===1 ? memorySources[0] : memorySources.find(message=>message.turn===turn);
    return source ? [{ source, target:reply.forgetMemory ?? reply.memoryId, forget:!!reply.forgetMemory,
      text:reply.memory, date:reply.memoryDate, time:reply.memoryTime, short:reply.shortMemory, until:reply.memoryUntil,
      reminderOnly:reply.reminderOnly, rememberAgain:reply.rememberAgain, preferredName }] : [];
  });
  const quoteCandidates = parsed.filter(reply => reply.type !== 'image').map(reply => ({
    reply,
    explicit: unanswered.find(message => message.turn === reply.replyTo)?.id,
    memory: memorySources.find(message => message.turn === reply.memorySource)?.id,
  }));
  const quote = quoteCandidates.find(candidate => candidate.explicit) ?? quoteCandidates.find(candidate => candidate.memory);
  const deliveryReplies = parsed.map(reply => ({
    ...reply,
    quoteId: quote && reply === quote.reply ? quote.explicit ?? quote.memory : undefined,
  }));
  const db = await pool.connect();
  try {
    await db.query('begin');
    await lockCommerceAccount(db,source.user_id);
    const {acquired:lockAcquired,waitMs}=await lockChatWrite(db,source.character_id,job.conversationId);
    const timing={receivedAt:source.oldest_input_at?.toISOString(),modelFinishedAt:modelFinishedAt.toISOString(),
      lockWaitMs:waitMs};
    const base = await completeOwnedAITask(db,task,{...chatTaskMetrics(result.attempts,result),affinityScore,timing});
    if (!base) { await db.query('rollback'); return false; }
    const allowed = await db.query(`
      select 1 from chat_conversations v join users u on u.id=v.user_id and u.status='active'
      join characters c on c.id=v.character_id and c.status='published' and c.published_data is not null
        and ${characterInteractionSql('v.user_id')} where v.id=$1
      for share of u,c
    `, [job.conversationId]);
    if (allowed.rowCount !== 1) throw new OpenAIError('CHAT_INTERACTION_UNAVAILABLE',409,'会话已不可互动');
    if (!await consumeChatAllowance(db,source.user_id)) {
      throw Object.assign(new OpenAIError('CHAT_QUOTA_EMPTY',409,'聊天额度不足'),{attempts:result.attempts});
    }
    const mediaTasks=await saveChatBubbles(db,{user:source.user_id,character:source.character_id,conversation:job.conversationId,
      turn:job.turn,language:job.language,taskId:task.id,roundId:task.chat_round_id,firstPart:1},
      deliveryReplies,base,replyTypes.includes('audio'),voiceReplyRequired);
    if (task.chat_round_id) {
      const round = await db.query(`
        update chat_reply_rounds set status='delivering',first_visible_at=$3,updated_at=now()
        where id=$1 and active_task_id=$2 and status='generating'
      `, [task.chat_round_id,task.id,base]);
      if (round.rowCount !== 1) throw new Error('CHAT_ROUND_CHANGED');
    }
    await db.query(`update chat_conversations v set updated_at=$2,
      summary_due_at=case when v.summary_due_at is null and exists (
        select 1 from chat_messages m where ${chatSummaryMessagesSql} order by m.visible_at,m.id limit 1 offset ($3::int-1)
      ) then now()+interval '30 seconds' else v.summary_due_at end
      where v.id=$1`, [job.conversationId,base,summaryTriggerMessages]);
    await db.query('commit');
    console.info(JSON.stringify({event:'chat_reply_committed',taskId:task.id,roundId:task.chat_round_id,
      receivedAt:timing.receivedAt,modelFinishedAt:timing.modelFinishedAt,
      lockWaitMs:timing.lockWaitMs,lockHeldMs:Math.round(performance.now()-lockAcquired),committedAt:new Date().toISOString(),
      hasMedia:deliveryReplies.some(reply=>reply.type!=='text'),autoUnlockTasks:mediaTasks.length}));
    return {userId:source.user_id,mediaTasks,saveMemories:memoryContext && memoryChanges.length
      ? () => saveChatMemories(pool,job.conversationId,task.id,memoryContext,memoryChanges,job.language) : undefined};
  } catch (error) {
    await db.query('rollback');
    throw error;
  } finally { db.release(); }
}

/** 规范化请求语言，未支持的语言使用简体中文。 */
export function chatLanguage(header: string | string[] | undefined): ClientLocale {
  const value = typeof header === 'string' ? header.trim().toLowerCase() : '';
  if (value === 'zh-tw') return 'zh-TW';
  if (value === 'en' || value === 'ja' || value === 'ko') return value;
  return 'zh-CN';
}
