import { characterInteractionSql } from '../../market/market-access.js';
import { CHAT_READ_CHANNEL, chatReadThroughSql, chatUnreadCount } from '../realtime/chat-unread.js';
import type { ClientChatDeliveryCursor, ClientChatProfile } from '@aip/contracts';
import chatLimits from '@aip/contracts/chat-limits.json' with { type: 'json' };
import affinityStages from '@aip/contracts/affinity-stages.json' with { type: 'json' };
import type { FastifyInstance } from 'fastify';
import multipart from '@fastify/multipart';
import type pg from 'pg';
import { lockCommerceAccount, readChatAllowance } from '../../commerce/commerce-account.js';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { clientError } from '../../../locales/client-errors.js';
import { createQueueConnection } from '../../../infrastructure/queue.js';
import { readClientAccount, isClientWriteOriginAllowed } from '../../user-management/client-auth.routes.js';
import { createAIQueue } from '../../ai/text/ai-tasks.js';
import { chatLanguage } from '../reply/chat-worker.js';
import { chatMessageReadSql } from './chat-rounds.js';
import { chatPendingReplyCountSql, chatStateColumns, chatStateJoins, chatStateView, readChatTaskReceipts } from './chat-state.js';
import { CHAT_PENDING_CHANNEL } from '../realtime/chat-presence.js';
import { affinityView, CHAT_CHARACTER_CHANNEL } from '../relationship/chat-affinity.js';
import { upgradePrivateCompanion } from '../relationship/chat-companions.js';
import { CLIENT_ACCOUNT_CHANNEL } from '../../commerce/account-overview.js';
import { appendUserChatMessage } from './chat-messages.js';
import { updateCharacterInteractionCounts } from '../../character/character-statistics.js';
import { publishedCharacterCoverUrl, publishedCoverFileSql, publishedCoverJoin, type PublishedCoverFile } from '../../character/character-publication.js';
import type { createStorageRegistry } from '../../file/storage.js';
import { registerChatMemoryRoutes } from '../memory/chat-memory.routes.js';
import { openChatConversation, scheduleOnboardingSecond } from '../outreach/chat-opening.js';
import { chatPhotoGenerationSql, chatPhotoMessageJoin, chatPhotoSizeSql } from '../photos/chat-photos.js';
import { chatVoiceJoin,chatVoicePlaybackUrl,chatVoiceSql,chatVoiceTextSql,recordingMime,storeChatVoice,voiceUploadLimit } from '../voice/chat-voices.js';
import { registerChatVoiceRoutes } from '../voice/chat-voice.routes.js';
import { activeChatConversationSql, lockChatWrite } from './chat-conversation.js';

const params = z.object({ characterId: z.uuid() });
const readInput = z.object({ messageId: z.uuid() }).strict();
const input = z.object({ id: z.uuid(), text: z.string().min(1).max(4000).refine(text => !!text.trim()), privateMode:z.boolean().optional() }).strict();
const voiceInput = input.extend({ durationMs:z.coerce.number().int().min(1000).max(60000),
  privateMode:z.enum(['true','false']).transform(value=>value==='true').optional() });
const pagination = z.object({ before: z.uuid().optional(), after: z.uuid().optional() }).strict()
  .refine(({before,after})=>!(before && after));
const pageSize = 50;
const companionsPage = z.object({ page:z.coerce.number().int().min(1).max(100000).default(1) }).strict();
const companionsPageSize = 24;
const companionUpgradeInput = z.object({}).strict();
const privateModeInput = z.object({ enabled:z.boolean() }).strict();

function quotaError(request: Parameters<typeof clientError>[0]) {
  return clientError(request,'chatQuotaEmpty');
}

// 统一转换角色资料，只公开可展示字段。
function character(row: { character_id: string; name: string; cover: PublishedCoverFile | null; published: boolean; last_text?: string; unread_count?: number; value?:number; highest?:number; private_role?:boolean; owns_companion?:boolean },
  online:boolean,storage:ReturnType<typeof createStorageRegistry>,resourceDomain:string) {
  return { characterId: row.character_id, name: row.name, canSend: row.published, lastText: row.last_text, unreadCount: row.unread_count,
    affinity:affinityView(row.value,row.highest,row.private_role),ownsCompanion:row.owns_companion??false,
    online: row.published && online,
    coverUrl: publishedCharacterCoverUrl(row.character_id,row.cover,storage,resourceDomain) };
}

/** 注册普通用户的会话查询、开场、发送、阅读和记忆接口。 */
export function registerClientChat(app: FastifyInstance, pool: pg.Pool, rateLimit: (key: string, limit: number, seconds: number) => Promise<boolean>, queueUrl: string,
  storage:ReturnType<typeof createStorageRegistry>,resourceDomain:string,
  readOnline: () => Promise<boolean> = async () => false, notifyChatOpening?: () => void) {
  let producer: ReturnType<typeof createQueueConnection> | undefined;
  let queue: ReturnType<typeof createAIQueue> | undefined;
  app.register(multipart,{limits:{fileSize:voiceUploadLimit,files:1,fields:4,fieldSize:16000,parts:6}});
  // 落库后广播会话状态或待处理消息，通知失败由定期补扫恢复。
  async function publishChatNotification(channel: string, id: string) {
    const notifier = producer ??= createQueueConnection(queueUrl, 'producer');
    queue ??= createAIQueue(notifier);
    await queue.client;
    await notifier.publish(channel,id);
  }
  app.addHook('onClose', async () => { await queue?.close(); producer?.disconnect(); });
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    if (request.ws) return reply.code(404).send();
    if (request.method !== 'GET' && !isClientWriteOriginAllowed(request)) return reply.code(403).send(clientError(request,'invalidOrigin'));
    const account = await readClientAccount(pool, request);
    if (!account) return reply.code(401).send(clientError(request,'signInRequired'));
    request.chatUserId = account.id;
  });

  registerChatMemoryRoutes(app,pool,rateLimit);
  registerChatVoiceRoutes(app,pool,storage,queueUrl,rateLimit);

  app.get('/companions',async(request,reply)=>{
    const query=companionsPage.safeParse(request.query);
    if(!query.success)return reply.code(400).send(clientError(request,'invalidPage'));
    const {page}=query.data;
    const {rows}=await pool.query<Parameters<typeof character>[0]&{occupation:string;signature:string;listed:boolean}>(`
      select c.id as character_id,coalesce(c.published_data->>'name',c.name) as name,
        ${publishedCoverFileSql} as cover,
        coalesce(nullif(c.published_data->'translations'->'locales'->($4::text)->>'occupation',''),c.published_data->>'occupation','') as occupation,
        coalesce(nullif(c.published_data->'translations'->'locales'->($4::text)->>'signature',''),c.published_data->>'signature','') as signature,
        exists (select 1 from character_market_offers o where o.character_id=c.id and o.seller_id=$1
          and o.kind='sale' and o.status='open') as listed,
        (c.status='published' and c.published_data is not null) as published,true as private_role,true as owns_companion
      from characters c ${publishedCoverJoin}
      where c.private_owner_id=$1 order by c.id limit $2 offset $3
    `,[request.chatUserId,companionsPageSize+1,(page-1)*companionsPageSize,chatLanguage(request.headers.language)]);
    return {data:rows.slice(0,companionsPageSize).map(row=>({
      ...character(row,false,storage,resourceDomain),occupation:row.occupation,signature:row.signature,listed:row.listed,
    })),
      pagination:{nextPage:rows.length>companionsPageSize?page+1:null}};
  });

  app.post('/:characterId/companion',async(request,reply)=>{
    const id=params.safeParse(request.params);
    if(!id.success||!companionUpgradeInput.safeParse(request.body).success)return reply.code(400).send(clientError(request,'invalidRequest'));
    const user=request.chatUserId;
    if(!await rateLimit('companion-upgrade:'+user,10,60))return reply.code(429).send(clientError(request,'chatBusy'));
    const {characterId}=id.data;
    const result=await upgradePrivateCompanion(pool,user,characterId);
    if(result.error)return reply.code(409).send(clientError(request,result.error));
    if(result.upgraded)void Promise.allSettled([
      publishChatNotification(CHAT_CHARACTER_CHANNEL,characterId),
      publishChatNotification(CLIENT_ACCOUNT_CHANNEL,user),
    ]);
    return {data:{affinity:result.affinity}};
  });

  app.get('/', async request => {
    const { rows } = await pool.query(`
      select v.character_id, coalesce(c.published_data->>'name',v.character_name) as name,
        ${publishedCoverFileSql} as cover, coalesce(c.status='published' and ${characterInteractionSql('v.user_id')},false) as published,
        coalesce(a.value,0) as value,coalesce(a.highest,0) as highest,(c.private_owner_id is not null) as private_role,
        coalesce(c.private_owner_id=v.user_id,false) as owns_companion,
        (select case when m.type='audio' and m.role='assistant' and exists (
          select 1 from chat_voices vm where vm.id=m.id and vm.conversation_id=v.id and vm.status<>'ready'
        ) then '' when m.type='image' and exists (
          select 1 from chat_photos p where p.id=m.id and p.conversation_id=v.id and p.status<>'ready'
        ) then '' else m.text end from chat_messages m
        where m.conversation_id=v.id and m.visible_at<=now() order by m.visible_at desc,m.id desc limit 1) as last_text,
        ${chatUnreadCount} as unread_count
      from chat_conversations v left join characters c on c.id=v.character_id
      ${publishedCoverJoin}
      left join character_affinities a on a.user_id=v.user_id and a.character_id=v.character_id
      where v.user_id=$1 and ${activeChatConversationSql} order by v.updated_at desc,v.id desc limit 100
    `, [request.chatUserId]);
    const online = await readOnline();
    return { data: rows.map(item=>character(item,online,storage,resourceDomain)) };
  });

  app.get('/:characterId/profile', async (request, reply) => {
    const id = params.safeParse(request.params);
    if (!id.success) return reply.code(400).send(clientError(request,'invalidRequest'));
    const characterId = id.data.characterId;
    const { rows } = await pool.query(`
      select $2::uuid as character_id, coalesce(c.published_data->>'name',v.character_name) as name,
        ${publishedCoverFileSql} as cover, coalesce(c.status='published' and ${characterInteractionSql('$1')},false) as published,
        (v.id is not null) as has_conversation,
        coalesce(a.value,0) as value,coalesce(a.highest,0) as highest,(c.private_owner_id is not null) as private_role,
        coalesce(c.private_owner_id=$1,false) as owns_companion,
        case when c.published_data is not null then jsonb_build_object(
          'age',c.published_data->'age','countryRegion',c.published_data->>'countryRegion',
          'occupation',coalesce(nullif(c.published_data->'translations'->'locales'->($3::text)->>'occupation',''),c.published_data->>'occupation',''),
          'signature',coalesce(nullif(c.published_data->'translations'->'locales'->($3::text)->>'signature',''),c.published_data->>'signature',''),
          'publicDescription',coalesce(c.published_data->>'publicDescription','')
        ) end as details
      from (select $2::uuid as id) wanted
      left join chat_conversations v on v.user_id=$1 and v.character_id=wanted.id and ${activeChatConversationSql}
      left join characters c on c.id=wanted.id
      ${publishedCoverJoin}
      left join character_affinities a on a.user_id=$1 and a.character_id=wanted.id
      where v.id is not null or (c.status='published' and c.published_data is not null)
    `, [request.chatUserId, characterId, chatLanguage(request.headers.language)]);
    if (rows.length !== 1) return reply.code(404).send(clientError(request,'chatUnavailable'));
    const row = rows[0];
    const canViewProfile = row.published || row.has_conversation;
    const data: ClientChatProfile = {
      ...character({...row,cover:canViewProfile ? row.cover : null},await readOnline(),storage,resourceDomain),
      ...(canViewProfile && row.details ? {details:row.details} : {}),
    };
    return {data};
  });

  app.get('/:characterId/state', async (request,reply)=>{
    const id=params.safeParse(request.params);
    if (!id.success) return reply.code(400).send(clientError(request,'invalidRequest'));
    const {rows:[row]}=await pool.query(`
      select v.id,${chatReadThroughSql} as read_through,${chatStateColumns}
      from chat_conversations v ${chatStateJoins}
      where v.user_id=$1 and v.character_id=$2 and ${activeChatConversationSql}
    `,[request.chatUserId,id.data.characterId]);
    const recentTask=row?.active_task_id??row?.latest_task_id;
    const readMessageIds=recentTask ? await readChatTaskReceipts(pool,row.id,[recentTask]) : [];
    return {data:{...chatStateView(row),readThrough:row?.read_through??null,...(readMessageIds.length?{readMessageIds}:{})}};
  });

  app.put('/:characterId/private-mode', async (request,reply)=>{
    const scope=params.safeParse(request.params);
    const body=privateModeInput.safeParse(request.body);
    if(!scope.success||!body.success)return reply.code(400).send(clientError(request,'invalidRequest'));
    const user=request.chatUserId;
    const {characterId}=scope.data;
    const {enabled}=body.data;
    const db=await pool.connect();
    try {
      await db.query('begin');
      await lockCommerceAccount(db,user);
      if(enabled){
        const {rows:[role]}=await db.query<{name:string}>(`
          select c.published_data->>'name' as name from characters c
          where c.id=$2 and c.status='published' and c.published_data is not null
            and ${characterInteractionSql('$1')} and (c.private_owner_id is not null or exists (
              select 1 from character_affinities a where a.user_id=$1 and a.character_id=c.id and a.highest>=$3
            )) for share of c
        `,[user,characterId,affinityStages[4]!.min*100]);
        if(!role?.name){
          await db.query('rollback');
          return reply.code(403).send(clientError(request,'privateModeUnavailable'));
        }
        for (const isPrivate of [false,true]) {
          await db.query(`insert into chat_conversations(id,user_id,character_id,character_name,is_private)
            select $1,$2,$3,$4,$5 where not exists (
              select 1 from chat_conversations where user_id=$2 and character_id=$3 and coalesce(is_private,false)=$5
            )`,[randomUUID(),user,characterId,role.name,isPrivate]);
        }
      }
      await db.query(`update chat_conversations set private_mode=$3 where user_id=$1 and character_id=$2
        and not coalesce(is_private,false) and private_mode is distinct from $3`,
        [user,characterId,enabled]);
      await db.query('commit');
    } catch(error) {
      await db.query('rollback').catch(()=>undefined);
      throw error;
    } finally { db.release(); }
    void publishChatNotification(CHAT_READ_CHANNEL,`${user}:${characterId}`).catch(()=>undefined);
    return {data:{privateMode:enabled}};
  });

  app.get('/:characterId', async (request,reply)=>{
    const id=params.safeParse(request.params);
    const query=pagination.safeParse(request.query);
    if (!id.success || !query.success) return reply.code(400).send(clientError(request,'invalidRequest'));
    const {before,after}=query.data;
    const cursorKey=after?'nextAfterMessageId':'beforeMessageId';
    const {rows:[conversation]}=await pool.query<{id:string;is_private:boolean|null}>(
      `select v.id,v.is_private from chat_conversations v where user_id=$1 and character_id=$2 and ${activeChatConversationSql}`,
      [request.chatUserId,id.data.characterId]);
    if (!conversation) return {data:{messages:[],[cursorKey]:null,privateMode:false}};
    const order=after?'asc':'desc';
    const edgeOrder=after?'desc':'asc';
    // 历史向前翻，断线后按同一排序键通过 HTTP 向后补齐。
    const detail = (await pool.query(`
      with page as (
        select m.id,m.role,m.text,m.type,m.visible_at,m.task_id,m.reply_round_id,m.reply_to_message_id,m.conversation_id from chat_messages m
        where m.conversation_id=$1 and m.visible_at<=now()
          and ($2::uuid is null or (m.visible_at,m.id)${after?'>':'<'}(
            select anchor.visible_at,anchor.id from chat_messages anchor
            where anchor.id=$2 and anchor.conversation_id=$1 and anchor.visible_at<=now() limit 1
          ))
        order by m.visible_at ${order},m.id ${order} limit ($3::int+1)
      ), visible as (
        select m.id,m.role,${chatVoiceTextSql} as text,coalesce(m.type,'text') as type,m.visible_at as "visibleAt",
          p.status as photo,${chatPhotoSizeSql} as "photoSize",${chatPhotoGenerationSql} as "photoGeneration",
          ${chatVoiceSql('$4')} as voice,
          case when ${chatMessageReadSql} then true end as read,
          case when m.reply_to_message_id is not null then jsonb_build_object('id',m.reply_to_message_id,'text',left(q.text,100)) end as quote
        from (select * from page order by visible_at ${order},id ${order} limit $3) m
        ${chatPhotoMessageJoin}
        ${chatVoiceJoin}
        left join ai_tasks t on t.id=m.task_id and m.role='user'
        left join chat_reply_rounds r on r.id=m.reply_round_id and r.conversation_id=$1 and m.role='user'
        left join chat_messages q on q.conversation_id=$1 and q.id=m.reply_to_message_id and q.visible_at<=now()
      )
      select (select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(visible)) order by "visibleAt",id),'[]'::jsonb) from visible) as messages,
        case when (select count(*) from page)>$3
          then (select id from visible order by "visibleAt" ${edgeOrder},id ${edgeOrder} limit 1)
        end as "pageEdge"
    `, [conversation.id,before??after??null,pageSize,resourceDomain])).rows[0];
    return {data:{messages:detail.messages,[cursorKey]:detail.pageEdge,privateMode:conversation.is_private===true}};
  });

  app.post('/:characterId/open', async (request, reply) => {
    const scope = params.safeParse(request.params);
    if (!scope.success) return reply.code(400).send(clientError(request,'invalidRequest'));
    const user = request.chatUserId;
    if (!await rateLimit('chat:open:'+user,30,60)) return reply.code(429).send(clientError(request,'chatBusy'));
    const {opened,scheduled} = await openChatConversation(pool,user,scope.data.characterId,await readOnline());
    if (scheduled) notifyChatOpening?.();
    return { data: {opened} };
  });

  app.post('/:characterId/read', async (request, reply) => {
    const scope = params.safeParse(request.params);
    const body = readInput.safeParse(request.body);
    if (!scope.success || !body.success) return reply.code(400).send(clientError(request,'invalidRequest'));
    const values = [request.chatUserId, scope.data.characterId, body.data.messageId];
    // 只接受本会话已交付的角色回复，并让跨标签页的游标只能前进。
    const db = await pool.connect();
    let changed = false;
    let scheduled = false;
    try {
      await db.query('begin');
      await lockCommerceAccount(db,request.chatUserId);
      const { rows: [updated] } = await db.query<{ id: string }>(`
        update chat_conversations v set read_through_at=m.visible_at,read_through_id=m.id
        from chat_messages m where v.user_id=$1 and v.character_id=$2 and m.id=$3 and m.conversation_id=v.id
          and m.role='assistant' and m.visible_at<=statement_timestamp()
          and (v.read_through_at is null or (v.read_through_at,v.read_through_id)<(m.visible_at,m.id))
        returning v.id
      `,values);
      changed = !!updated;
      if (updated) scheduled = await scheduleOnboardingSecond(db,request.chatUserId,updated.id);
      await db.query('commit');
    } catch (error) {
      await db.query('rollback');
      throw error;
    } finally { db.release(); }
    if (scheduled) notifyChatOpening?.();
    const { rows } = await pool.query<{ unread_count: number; read_through:ClientChatDeliveryCursor|null }>(`
      select ${chatUnreadCount} as unread_count,${chatReadThroughSql} as read_through from chat_conversations v
      where v.user_id=$1 and v.character_id=$2 and exists (
        select 1 from chat_messages m where m.id=$3 and m.conversation_id=v.id
          and m.role='assistant' and m.visible_at<=statement_timestamp()
      )
    `, values);
    if (rows.length !== 1) return reply.code(404).send(clientError(request,'chatUnavailable'));
    if (changed) {
      const scopeKey = request.chatUserId + ':' + scope.data.characterId;
      void publishChatNotification(CHAT_READ_CHANNEL,scopeKey).catch(() => undefined);
    }
    return { data: { unreadCount: rows[0]!.unread_count,readThrough:rows[0]!.read_through } };
  });

  app.post('/:characterId/messages', { bodyLimit: 24576 }, async (request, reply) => {
    const id = params.safeParse(request.params);
    if (!id.success) return reply.code(400).send(clientError(request,'invalidRequest'));
    const user = request.chatUserId;
    const json=input.safeParse(request.body);
    if(!request.isMultipart()&&!json.success)return reply.code(400).send(clientError(request,'invalidRequest'));
    if (!await rateLimit('chat:' + user, 15, 60)) return reply.code(429).send(clientError(request,'chatBusy'));
    let message=json.data;
    let recording:{body:Buffer;mime:string;durationMs:number}|undefined;
    if(request.isMultipart()){
      const fields:Record<string,unknown>={};
      let audio:Buffer|undefined;
      let mime:string|undefined;
      try{
        for await(const part of request.parts()){
          if(part.type==='field')fields[part.fieldname]=part.value;
          else if(part.fieldname==='recording'){audio=await part.toBuffer();mime=await recordingMime(audio,part.mimetype);}
          else part.file.resume();
        }
      }catch{return reply.code(400).send(clientError(request,'invalidRequest'));}
      const voice=voiceInput.safeParse(fields);
      if(!voice.success||!audio||!mime)return reply.code(400).send(clientError(request,'invalidRequest'));
      recording={body:audio,mime,durationMs:voice.data.durationMs};
      message={id:voice.data.id,text:voice.data.text,privateMode:voice.data.privateMode};
    }
    if(!message)return reply.code(400).send(clientError(request,'invalidRequest'));
    const type=recording?'audio':'text';
    const db = await pool.connect();
    const characterId = id.data.characterId;
    let conversationId: string;
    let pendingReplyCount: number;
    let saved: Awaited<ReturnType<typeof appendUserChatMessage>>;
    let storedKey:string|undefined;
    try {
      await db.query('begin');
      await lockCommerceAccount(db,user);
      const existing = (await db.query<{id:string;started_at:Date|null;already_started:boolean;pending_reply_count:number;is_private:boolean|null}>(`
        select v.id,v.started_at,v.is_private,${chatPendingReplyCountSql} as pending_reply_count,
          exists(select 1 from chat_conversations other where other.user_id=v.user_id and other.character_id=v.character_id
            and other.started_at is not null) as already_started
        from chat_conversations v where v.user_id=$1 and v.character_id=$2 and ${activeChatConversationSql}
      `,[user,characterId])).rows[0];
      if(message.privateMode!==undefined && message.privateMode!==(existing?.is_private===true)){
        await db.query('rollback');
        return reply.code(409).send(clientError(request,'chatUnavailable'));
      }
      conversationId = existing?.id ?? randomUUID();
      pendingReplyCount = existing?.pending_reply_count ?? 0;
      const previous = (await db.query(`select task_id,role,text,to_json(visible_at) as "visibleAt",coalesce(type,'text') as type
        from chat_messages where id=$1 and conversation_id=$2`,[message.id,conversationId])).rows[0];
      if (previous) {
        if(previous.role!=='user'||previous.type!==type||previous.text!==message.text){
          await db.query('commit');return reply.code(409).send(clientError(request,'invalidRequest'));
        }
        const voice=recording?(await db.query<{duration_ms:number;provider:string;object_key:string}>("select duration_ms,provider,object_key from chat_voices where id=$1 and conversation_id=$2 and status='ready'",[message.id,conversationId])).rows[0]:undefined;
        await db.query('commit');
        return reply.code(202).send({ data: { taskId: previous.task_id, online: await readOnline().catch(()=>false), pendingReplyCount,
          message: { id: message.id, role: 'user', type, text: message.text, visibleAt: previous.visibleAt,
            ...(voice?{voice:{status:'ready',durationMs:voice.duration_ms,playbackUrl:chatVoicePlaybackUrl(resourceDomain,voice.provider,voice.object_key)}}:{}) } } });
      }
      let writeLock=recording ? undefined : await lockChatWrite(db,characterId,conversationId);
      const readPublished=async ()=>(await db.query<{name:string;voice_allowed:boolean}>(`select c.published_data->>'name' as name,
        (not $3::boolean or c.private_owner_id is not null or exists (select 1 from character_affinities a
          where a.character_id=c.id and a.user_id=$2 and a.highest>=3000)) as voice_allowed
        from characters c where c.id=$1 and c.status='published' and c.published_data is not null and ${characterInteractionSql('$2')}`,[characterId,user,!!recording])).rows[0];
      let published=await readPublished();
      if (!published?.name) {
        await db.query('rollback'); return reply.code(404).send(clientError(request,'chatUnavailable'));
      }
      if(recording && !published.voice_allowed){
        await db.query('rollback');return reply.code(403).send(clientError(request,'voiceUnavailable'));
      }
      if (pendingReplyCount>=chatLimits.pendingReplyLimit) {
        await db.query('rollback');
        return reply.code(409).send(clientError(request,'chatPendingLimit'));
      }
      const quota=await readChatAllowance(db,user);
      if (!quota.checkIn && !quota.daily && !quota.permanent) {
        await db.query('rollback'); return reply.code(409).send(quotaError(request));
      }
      if(recording){
        await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['chat-voice-message:'+message.id]);
        if((await db.query('select 1 from chat_voices where id=$1',[message.id])).rowCount){
          await db.query('rollback');return reply.code(409).send(clientError(request,'invalidRequest'));
        }
        storedKey=await storeChatVoice(storage.active,message.id,recording.body,recording.mime);
      }
      writeLock??=await lockChatWrite(db,characterId,conversationId);
      // 上传期间角色可能下架或转让，在共享锁内确认当前互动资格再写消息。
      if (recording) {
        published=await readPublished();
        if (!published?.name) {
          await db.query('rollback');
          return reply.code(404).send(clientError(request,'chatUnavailable'));
        }
        if (!published.voice_allowed) {
          await db.query('rollback'); return reply.code(403).send(clientError(request,'voiceUnavailable'));
        }
      }
      saved = await appendUserChatMessage(db, {
        id: message.id, conversationId, userId: user, characterId, characterName: published.name,
        createConversation: !existing, type, text: message.text, language: chatLanguage(request.headers.language),
      });
      if(recording && storedKey){
        await db.query("insert into chat_voices(id,conversation_id,status,duration_ms,provider,location,object_key,mime_type) values($1,$2,'ready',$3,$4,$5,$6,$7)",
          [message.id,conversationId,recording.durationMs,storage.active.provider,storage.active.location,storedKey,recording.mime]);
        saved.voice={status:'ready',durationMs:recording.durationMs,playbackUrl:chatVoicePlaybackUrl(resourceDomain,storage.active.provider,storedKey)};
      }
      if (!existing?.already_started && !existing?.started_at) await updateCharacterInteractionCounts(db,characterId,0,1);
      await db.query('commit');
      storedKey=undefined;
      const accepted={event:'chat_message_accepted',type,lockWaitMs:writeLock.waitMs,
        lockHeldMs:Math.round(performance.now()-writeLock.acquired),sendMs:Math.round(reply.elapsedTime)};
      request.log.info(accepted);
      reply.raw.once('finish',()=>request.log.info({event:'chat_send_finished',status:reply.statusCode,
        elapsedMs:Math.round(reply.elapsedTime)}));
    } catch (error) {
      await db.query('rollback').catch(()=>undefined);
      throw error;
    } finally {
      if(storedKey){
        const used=await db.query('select 1 from chat_voices where id=$1 and object_key=$2',[message.id,storedKey]).catch(()=>null);
        if(used&&!used.rowCount)await storage.active.remove(storedKey).catch(()=>undefined);
      }
      db.release();
    }
    void publishChatNotification(CHAT_PENDING_CHANNEL,saved.id).catch(()=>{
      request.log.warn({event:'chat_pending_notification_failed',messageId:saved.id});
    });
    const online = await readOnline().catch(()=>false);
    return reply.code(202).send({ data: { taskId: null,online,pendingReplyCount:pendingReplyCount+1,message:saved } });
  });

}

declare module 'fastify' {
  interface FastifyRequest { chatUserId: string }
}
