import { characterInteractionSql } from '../../market/market-access.js';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import type { ClientChatDeliveryCursor, ClientChatMessage, ClientChatSocketReady, ClientChatUpdate } from '@aip/contracts';
import { z } from 'zod';
import { createQueueConnection } from '../../../infrastructure/queue.js';
import { clientError } from '../../../locales/client-errors.js';
import { isClientWriteOriginAllowed, readClientAccount } from '../../user-management/client-auth.routes.js';
import { AI_CHANNEL } from '../../ai/text/ai-tasks.js';
import { CHAT_READ_CHANNEL, chatReadThroughSql, chatUnreadCount, nextChatDeliverySql } from './chat-unread.js';
import { chatMessageReadSql } from '../conversation/chat-rounds.js';
import { chatStateColumns, chatStateJoins, chatStateView, readChatTaskReceipts } from '../conversation/chat-state.js';
import { CHAT_PENDING_CHANNEL, CHAT_PRESENCE_CHANNEL, chatPresenceIntervalMs } from './chat-presence.js';
import { affinityView, CHAT_CHARACTER_CHANNEL } from '../relationship/chat-affinity.js';
import { CLIENT_MARKET_CHANNEL } from '../../market/market-access.js';
import { CLIENT_ACCOUNT_CHANNEL } from '../../commerce/account-overview.js';
import { createAccountSocketUpdates } from '../../commerce/account-socket.js';
import { CLIENT_FEEDBACK_CHANNEL, readFeedbackNotification } from '../../feedback/feedback-notifications.js';
import { CHAT_OPENING_CHANNEL } from '../outreach/chat-opening.js';
import { scheduleChatReturnVisit } from '../outreach/chat-proactive.js';
import { CHAT_PHOTO_CHANNEL, chatPhotoGenerationSql, chatPhotoMessageJoin, chatPhotoSizeSql, readChatPhotoStates } from '../photos/chat-photos.js';
import { CHAT_VOICE_CHANNEL,chatVoiceJoin,chatVoiceSql,chatVoiceTextSql,readChatVoiceStates } from '../voice/chat-voices.js';
import { activeChatConversationSql } from '../conversation/chat-conversation.js';

const cursor = z.object({ at: z.iso.datetime({ offset: true }), id: z.uuid() }).strict();
const command = z.object({ characterId: z.uuid(), after: cursor.nullable(), privateMode:z.boolean().optional() }).strict().nullable();
const mediaCommand=z.object({type:z.enum(['photo-states','voice-states']),characterId:z.uuid(),ids:z.array(z.uuid()).min(1).max(50)}).strict();
const photoChangeIds=z.tuple([z.uuid(),z.uuid(),z.uuid()]);
const feedbackIds = z.union([z.tuple([z.uuid(),z.uuid()]), z.tuple([z.uuid(),z.uuid(),z.uuid()])]);
const limit = 8;
type ChatSummary=Required<Pick<ClientChatUpdate,'unreadCount'|'canSend'|'affinity'|'state'|'readThrough'|'ownsCompanion'>>;
type ChatWatch={
  after:ClientChatDeliveryCursor|null; timer?:NodeJS.Timeout; busy:boolean; dirty:boolean;
  privateMode?:boolean;
  taskIds?:Set<string>; sentRead?:Set<string>; summary?:ChatSummary;
};
type SocketPeer={
  receiveChat:(characterId:string,after:ClientChatDeliveryCursor|null,taskId?:string)=>void;
  sendAuthorized:(packet:string)=>Promise<void>;
  receivePhotos:(characterId:string,ids:string[])=>void;
  receiveVoices:(characterId:string,ids:string[])=>void;
  drop:()=>void;
};

/** 注册客户端实时连接，按账号推送聊天、资产和反馈事件。 */
export function registerClientSocket(app: FastifyInstance, pool: pg.Pool, queueUrl: string, resourceDomain: string, readOnline: () => Promise<boolean> = async () => false,
  notifyChatOpening?: () => void) {
  let broker: ReturnType<typeof createQueueConnection> | undefined;
  let ready: Promise<unknown> | undefined;
  const peers=new Map<string,Set<SocketPeer>>();
  const disconnects = new Set<() => void>();
  const presenceClients = new Set<(online: boolean) => void>();
  let presenceRead: Promise<void> | undefined;
  const accountUpdates=createAccountSocketUpdates(pool);

  // 每个 API 实例共用一次探测，心跳过期时也会推送离线。
  function refreshPresence() {
    if (!presenceClients.size) return Promise.resolve();
    return presenceRead ??= readOnline().catch(()=>false).then(online => {
      for (const send of presenceClients) send(online);
    }).finally(() => { presenceRead=undefined; });
  }
  const presenceTimer = setInterval(() => void refreshPresence(),chatPresenceIntervalMs);
  presenceTimer.unref();

  // Redis 只发布任务或会话标识，正文与推送归属都从数据库读取。
  async function distribute(channel: string, id: string) {
    const readEvent = channel === CHAT_READ_CHANNEL;
    const pendingEvent = channel === CHAT_PENDING_CHANNEL;
    const openingEvent = channel === CHAT_OPENING_CHANNEL;
    const identifiers = readEvent ? id.split(':') : [id];
    if (!peers.size || identifiers.length !== (readEvent ? 2 : 1) || identifiers.some(value => !z.uuid().safeParse(value).success)) return;
    try {
      if (channel === CHAT_CHARACTER_CHANNEL) {
        const {rows} = await pool.query(`
          select v.user_id,v.character_id,
            (select jsonb_build_object('at',m.visible_at,'id',m.id) from chat_messages m
              where m.conversation_id=v.id and m.visible_at<=statement_timestamp() order by m.visible_at desc,m.id desc limit 1) as after
          from chat_conversations v where v.character_id=$1 and v.user_id=any($2::uuid[]) and ${activeChatConversationSql}
        `,[id,[...peers.keys()]]);
        for (const row of rows) for (const peer of peers.get(row.user_id)??[]) peer.receiveChat(row.character_id,row.after);
        return;
      }
      const result = readEvent ? await pool.query(`
        select v.user_id,v.character_id,
          (select jsonb_build_object('at',m.visible_at,'id',m.id) from chat_messages m
           where m.conversation_id=v.id and m.visible_at<=statement_timestamp() order by m.visible_at desc,m.id desc limit 1) as after
        from chat_conversations v where v.user_id=$1 and v.character_id=$2 and ${activeChatConversationSql}
      `, identifiers) : await pool.query(
        `select v.user_id,v.character_id,
          (select jsonb_build_object('at',p.visible_at,'id',p.id) from chat_messages p
           where p.conversation_id=m.conversation_id and (p.visible_at,p.id)<(m.visible_at,m.id)
           order by p.visible_at desc,p.id desc limit 1) as after
          from chat_messages m join chat_conversations v on v.id=m.conversation_id
          where ${pendingEvent || openingEvent ? 'm.id' : 'm.task_id'}=$1
            and ${activeChatConversationSql}
            and ${openingEvent ? "m.role='assistant' and exists (select 1 from chat_openings o where o.id=m.id and o.user_id=v.user_id and o.character_id=v.character_id and o.status='sent')" : 'm.part=0'}
          order by m.visible_at,m.id limit 1`, [id]);
      const row = result.rows[0];
      if (row) for (const peer of peers.get(row.user_id)??[]) peer.receiveChat(row.character_id,row.after,channel===AI_CHANNEL?id:undefined);
    } catch {
      // 读取失败时让连接重新同步，而不是忽略可能遗漏的事件。
      for (const drop of disconnects) drop();
    }
  }

  // 按反馈归属向在线连接分发状态或单条客服回复。
  async function distributeFeedback(value:string) {
    const ids=feedbackIds.safeParse(value.split(':'));
    if (!ids.success) return;
    const [userId,feedbackId,replyId]=ids.data;
    const active=peers.get(userId);
    if (!active?.size) return;
    try {
      const update=await readFeedbackNotification(pool,userId,feedbackId,replyId);
      if (!update) return;
      const packet=JSON.stringify(update);
      await Promise.all([...active].map(peer=>peer.sendAuthorized(packet).catch(peer.drop)));
    } catch { for(const peer of active) peer.drop(); }
  }

  // 每个 API 副本复用一个 Redis 订阅。
  async function connectBroker() {
    if (!broker) {
      const connection = createQueueConnection(queueUrl, 'producer', true);
      broker = connection;
      connection.on('message', (channel, value) => {
        if (channel === CHAT_PRESENCE_CHANNEL) void refreshPresence();
        else if (channel === CLIENT_ACCOUNT_CHANNEL) void accountUpdates.refresh(value);
        else if (channel === CLIENT_MARKET_CHANNEL) {
          for(const peer of peers.get(value)??[])void peer.sendAuthorized('{"type":"market-updated"}').catch(peer.drop);
        }
        else if (channel === CLIENT_FEEDBACK_CHANNEL) void distributeFeedback(value);
        else if (channel === CHAT_PHOTO_CHANNEL || channel === CHAT_VOICE_CHANNEL) {
          const change=photoChangeIds.safeParse(value.split(':'));
          if(change.success){
            const [userId,characterId,id]=change.data;
            for(const peer of peers.get(userId)??[]){
              if(channel===CHAT_PHOTO_CHANNEL)peer.receivePhotos(characterId,[id]);
              else peer.receiveVoices(characterId,[id]);
            }
          }
        }
        else void distribute(channel, value);
      });
      connection.on('close', () => {
        if (broker !== connection) return;
        broker = undefined;
        ready = undefined;
        connection.disconnect();
        for (const drop of disconnects) drop();
      });
      ready = connection.connect().then(() => connection.subscribe(AI_CHANNEL, CHAT_READ_CHANNEL, CHAT_PENDING_CHANNEL, CHAT_PRESENCE_CHANNEL,CHAT_CHARACTER_CHANNEL,CLIENT_ACCOUNT_CHANNEL,CLIENT_MARKET_CHANNEL,CLIENT_FEEDBACK_CHANNEL,CHAT_OPENING_CHANNEL,CHAT_PHOTO_CHANNEL,CHAT_VOICE_CHANNEL));
      void ready.catch(() => {
        if (broker === connection) { broker = undefined; ready = undefined; connection.disconnect(); }
      });
    }
    await ready;
  }

  app.addHook('preClose', async () => { clearInterval(presenceTimer); for (const drop of disconnects) drop(); });
  app.addHook('onClose', async () => { broker?.disconnect(); });
  app.get('/api/v1/ws', {
    websocket: true,
    async onRequest(request, reply) {
      reply.header('Cache-Control', 'private, no-store');
      if (!isClientWriteOriginAllowed(request)) return reply.code(403).send(clientError(request,'invalidOrigin'));
      const account = await readClientAccount(pool, request);
      if (!account) return reply.code(401).send(clientError(request,'signInRequired'));
      request.chatUserId = account.id;
    },
  }, (socket, request) => {
    const user = request.chatUserId;
    const active = peers.get(user) ?? new Set<SocketPeer>();
    if (active.size >= 8) { socket.close(1013); return; }
    const watches = new Map<string,ChatWatch>();
    const pendingPhotos=new Map<string,Set<string>>();
    let readingPhotos=false;
    let selected: string | undefined;
    let connected = false;
    let liveSince: string;
    let closed = false;
    let alive = true;
    let lastPresence: boolean | undefined;
    let unsubscribeAccount: (()=>void) | undefined;

    // 同一连接只推送变更后的在线状态。
    function sendPresence(online: boolean) {
      if (closed || !connected || lastPresence === online) return;
      if (socket.readyState !== 1 || socket.bufferedAmount > 512 * 1024) { drop(); return; }
      lastPresence = online;
      socket.send(JSON.stringify({type:'presence',online}));
    }

    // 关闭时清除本连接的所有交付定时器。
    function clean() {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      for (const watch of watches.values()) clearTimeout(watch.timer);
      watches.clear();
      pendingPhotos.clear();
      active.delete(peer);
      if (!active.size && peers.get(user) === active) peers.delete(user);
      disconnects.delete(drop);
      presenceClients.delete(sendPresence);
      unsubscribeAccount?.();
    }

    function drop() { clean(); socket.terminate(); }

    // 连接建立后用专用关闭码通知会话鉴权失败。
    function closeUnauthorized() {
      if (closed) return;
      socket.close(4401);
      clean();
    }

    // 发送私有账号数据前重新检查会话是否仍有效。
    async function sendAuthorized(packet:string) {
      if (closed || !connected) return;
      if ((await readClientAccount(pool,request))?.id!==user) { closeUnauthorized(); return; }
      if (closed) return;
      if (socket.readyState!==1 || socket.bufferedAmount>512*1024) { drop(); return; }
      socket.send(packet);
    }

    // 按连接顺序合并照片通知与重连补齐请求，避免迟到查询覆盖较新的状态。
    async function flushPhotos(){
      if(!connected||closed||readingPhotos)return;
      readingPhotos=true;
      try{
        while(!closed&&pendingPhotos.size){
          const [characterId,ids]=pendingPhotos.entries().next().value!;
          const batch=[...ids].slice(0,50);
          for(const id of batch)ids.delete(id);
          if(!ids.size)pendingPhotos.delete(characterId);
          const photos=await readChatPhotoStates(pool,user,characterId,batch);
          if(photos.length)await sendAuthorized(JSON.stringify({type:'chat',characterId,photos} satisfies ClientChatUpdate));
        }
      }catch{drop();}finally{readingPhotos=false;}
    }

    // 入队照片标识，查询时再次用连接所属账号和角色限制结果。
    function receivePhotos(characterId:string,ids:string[]){
      if(closed)return;
      const pending=pendingPhotos.get(characterId)??new Set<string>();
      for(const id of ids)pending.add(id);
      if(pending.size>150){drop();return;}
      pendingPhotos.set(characterId,pending);
      void flushPhotos();
    }

    // 当前账号的语音状态更新随已有连接推送，重连后可按消息编号补齐。
    function receiveVoices(characterId:string,ids:string[]){
      if(closed||characterId!==selected)return;
      void readChatVoiceStates(pool,user,characterId,ids,resourceDomain).then(voices=>{
        if(!closed&&voices.length)return sendAuthorized(JSON.stringify({type:'chat',characterId,voices} satisfies ClientChatUpdate));
      }).catch(drop);
    }

    // 只推送本次连接期间可见的新气泡，断线前的缺口由 HTTP 补齐。
    async function flush(characterId: string) {
      const watch = watches.get(characterId);
      if (!watch || closed || !connected) return;
      if (watch.busy) { watch.dirty = true; return; }
      watch.busy = true;
      clearTimeout(watch.timer);
      watch.timer=undefined;
      const taskIds=[...(watch.taskIds??[])];
      watch.taskIds?.clear();
      try {
        if ((await readClientAccount(pool, request))?.id !== user) { closeUnauthorized(); return; }
        const { rows } = await pool.query(`
          with conversation as (
            select v.id,v.pending_since,v.read_through_at,v.read_through_id,v.is_private,
              coalesce(c.status='published' and ${characterInteractionSql('v.user_id')},false) as published,
              coalesce(a.value,0) as value,coalesce(a.highest,0) as highest,(c.private_owner_id is not null) as private_role,
              coalesce(c.private_owner_id=v.user_id,false) as owns_companion
            from chat_conversations v left join characters c on c.id=v.character_id
            left join character_affinities a on a.user_id=v.user_id and a.character_id=v.character_id
            where v.user_id=$1 and v.character_id=$2 and ${activeChatConversationSql}
          ), fresh as (
            select m.id,m.role,${chatVoiceTextSql} as text,coalesce(m.type,'text') as type,m.visible_at as "visibleAt",
              p.status as photo,${chatPhotoSizeSql} as "photoSize",${chatPhotoGenerationSql} as "photoGeneration",
              ${chatVoiceSql('$7')} as voice,
              case when ${chatMessageReadSql} then true end as read,
              case when m.reply_to_message_id is not null then jsonb_build_object('id',m.reply_to_message_id,'text',left(q.text,100)) end as quote
            from conversation v join lateral (
              select id,role,text,type,visible_at,task_id,reply_round_id,reply_to_message_id,conversation_id from chat_messages m
              where m.conversation_id=v.id and ($8::boolean is null or coalesce(v.is_private,false)=$8)
                and m.visible_at>=$6::timestamptz and m.visible_at<=statement_timestamp()
                and ($3::timestamptz is null or (m.visible_at,m.id)>($3,$4::uuid))
              order by m.visible_at,m.id limit $5
            ) m on true
            ${chatPhotoMessageJoin}
            ${chatVoiceJoin}
            left join ai_tasks t on t.id=m.task_id and m.role='user'
            left join chat_reply_rounds r on r.id=m.reply_round_id and r.conversation_id=m.conversation_id and m.role='user'
            left join chat_messages q on q.id=m.reply_to_message_id and q.conversation_id=m.conversation_id and q.visible_at<=statement_timestamp()
          )
          select v.id,v.published,v.value,v.highest,v.private_role,v.owns_companion,
            ${chatUnreadCount} as unread_count,
            ${nextChatDeliverySql} as next_delivery_at,
            ${chatReadThroughSql} as read_through,
            (select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(fresh)) order by "visibleAt",id),'[]'::jsonb) from fresh) as messages,
            ${chatStateColumns}
          from conversation v ${chatStateJoins}
        `, [user,characterId,watch.after?.at ?? null,watch.after?.id ?? null,limit,liveSince,resourceDomain,watch.privateMode??null]);
        if (closed || watches.get(characterId) !== watch) return;
        const row = rows[0];
        if (!row) return;
        const messages = row.messages as ClientChatMessage[];
        const receipts=selected===characterId ? await readChatTaskReceipts(pool,row.id,taskIds) : [];
        if (closed || watches.get(characterId)!==watch) return;
        const sentRead=watch.sentRead??=new Set();
        for (const message of messages) if (message.read) sentRead.add(message.id);
        const readMessageIds=receipts.filter(id=>!sentRead.has(id));
        for (const id of readMessageIds) sentRead.add(id);
        while (sentRead.size>64) sentRead.delete(sentRead.values().next().value!);
        const summary:ChatSummary={unreadCount:row.unread_count,canSend:row.published,readThrough:row.read_through,ownsCompanion:row.owns_companion,
          affinity:affinityView(row.value,row.highest,row.private_role),state:chatStateView(row)};
        const packet:ClientChatUpdate={type:'chat',characterId};
        if (messages.length) packet.messages=messages;
        if (readMessageIds.length) packet.readMessageIds=readMessageIds;
        if (summary.unreadCount!==watch.summary?.unreadCount) packet.unreadCount=summary.unreadCount;
        if (selected===characterId && (summary.readThrough?.id!==watch.summary?.readThrough?.id || !watch.summary)) packet.readThrough=summary.readThrough;
        if (summary.canSend!==watch.summary?.canSend) packet.canSend=summary.canSend;
        if (summary.ownsCompanion!==watch.summary?.ownsCompanion) packet.ownsCompanion=summary.ownsCompanion;
        if (JSON.stringify(summary.affinity)!==JSON.stringify(watch.summary?.affinity)) packet.affinity=summary.affinity;
        if (selected===characterId && JSON.stringify(summary.state)!==JSON.stringify(watch.summary?.state)) packet.state=summary.state;
        if (Object.keys(packet).length>2) {
          packet.privateMode=summary.state.privateMode;
          if (socket.readyState !== 1 || socket.bufferedAmount > 512 * 1024) { drop(); return; }
          socket.send(JSON.stringify(packet));
        }
        watch.summary=summary;
        const last = messages.at(-1);
        if (last) watch.after = { at: last.visibleAt, id: last.id };
        if (messages.length === limit) watch.dirty = true;
        else if (row.next_at || row.next_delivery_at) {
          const next = Math.min(row.next_at ? new Date(row.next_at).getTime() : Infinity,
            row.next_delivery_at ? new Date(row.next_delivery_at).getTime() : Infinity);
          const wait = next - new Date(row.checked_at).getTime();
          watch.timer = setTimeout(() => { void flush(characterId); }, Math.max(25, wait + 10));
        } else if (selected !== characterId && !watch.dirty) watches.delete(characterId);
      } catch { drop(); }
      finally {
        watch.busy = false;
        if (watch.dirty && watches.get(characterId) === watch) {
          watch.dirty = false;
          void flush(characterId);
        }
      }
    }

    // 没打开的会话也可更新列表摘要，交付完毕后释放临时观察。
    function receive(characterId: string, after: ClientChatDeliveryCursor | null,taskId?:string) {
      const watch:ChatWatch=watches.get(characterId)??{after,busy:false,dirty:false};
      if (taskId && selected===characterId) (watch.taskIds??=new Set()).add(taskId);
      watches.set(characterId,watch);
      void flush(characterId);
    }

    const heartbeat = setInterval(() => {
      if (!alive) { drop(); return; }
      alive = false;
      socket.ping();
      void readClientAccount(pool, request).then(account => {
        if (!account) closeUnauthorized();
      }, drop);
    }, 25000);
    socket.on('pong', () => { alive = true; });
    socket.on('error', clean);
    socket.on('close', clean);
    socket.on('message', data => {
      let value: unknown;
      try { value = JSON.parse(data.toString()); } catch { socket.close(1008); return; }
      const media=mediaCommand.safeParse(value);
      if(media.success){
        if(media.data.characterId===selected){
          if(media.data.type==='photo-states')receivePhotos(media.data.characterId,media.data.ids);
          else receiveVoices(media.data.characterId,media.data.ids);
        }
        return;
      }
      const parsed = command.safeParse(value);
      if (!parsed.success) { socket.close(1008); return; }
      const previousId=selected;
      selected = parsed.data?.characterId;
      if(previousId&&previousId!==selected){
        const previous=watches.get(previousId);
        if(!previous?.timer&&!previous?.busy)watches.delete(previousId);
      }
      if (parsed.data) {
        clearTimeout(watches.get(parsed.data.characterId)?.timer);
        watches.set(parsed.data.characterId, { after: parsed.data.after, privateMode:parsed.data.privateMode??false, busy: false, dirty: false });
        void flush(parsed.data.characterId);
      }
    });
    const peer:SocketPeer={receiveChat:receive,receivePhotos,receiveVoices,sendAuthorized,drop};
    active.add(peer);
    peers.set(user, active);
    disconnects.add(drop);
    presenceClients.add(sendPresence);
    void connectBroker().then(async () => {
      if (closed) return;
      const {rows:[snapshot]}=await pool.query<{at:string;conversations:{characterId:string;unreadCount:number;nextDeliveryAt:string|null}[]}>(`
        select to_json(statement_timestamp()) as at,
          coalesce(jsonb_agg(to_jsonb(unread)),'[]'::jsonb) as conversations
        from (
          select v.character_id as "characterId",${chatUnreadCount} as "unreadCount",
            ${nextChatDeliverySql} as "nextDeliveryAt"
          from chat_conversations v where v.user_id=$1 and ${activeChatConversationSql}
        ) unread
        where unread."unreadCount">0 or unread."nextDeliveryAt" is not null
      `,[user]);
      if (closed) return;
      const {at,conversations}=snapshot!;
      liveSince=at;
      connected = true;
      const packet:ClientChatSocketReady={type:'ready',unread:conversations
        .filter(row=>row.unreadCount>0).map(({characterId,unreadCount})=>({characterId,unreadCount}))};
      socket.send(JSON.stringify(packet));
      // 重连前已入库、尚未到交付时间的消息也需要到时推送未读变化。
      for(const row of conversations){
        if(row.nextDeliveryAt&&!watches.has(row.characterId)){
          watches.set(row.characterId,{after:null,busy:false,dirty:false});
        }
      }
      unsubscribeAccount=accountUpdates.subscribe(user,{drop,send:sendAuthorized});
      void refreshPresence();
      for (const id of watches.keys()) void flush(id);
      void flushPhotos();
      void scheduleChatReturnVisit(pool,user).then(scheduled=>{
        if (scheduled) notifyChatOpening?.();
      }).catch(()=>request.log.error({event:'chat_return_visit_schedule_failed'}));
    }).catch(drop);
  });
}
