import { computed, reactive, ref, watch } from 'vue';
import type { ClientAccountUpdate, ClientChatDeliveryCursor, ClientChatSocketReady, ClientChatUpdate, ClientFeedbackUpdate } from '@aip/contracts';
import { clientAccount, restoreClientSession } from './client-api';
import { acceptClientAccountUpdate } from '../state/client-account-state';

export const marketUpdateSequence=ref(0);
export const chatConnected = ref(false);
export const clientChatOnline = ref<boolean | null>(null);
const unreadByCharacter=reactive(new Map<string,number>());
export const chatUnread=computed(()=>Array.from(unreadByCharacter.values()).reduce((total,count)=>total+count,0));
const listeners = new Set<(event: ClientChatUpdate) => void>();
const feedbackListeners=new Set<(event:ClientFeedbackUpdate)=>void>();
let current: { characterId: string; after: ClientChatDeliveryCursor | null; privateMode:boolean } | null = null;
let socket: WebSocket | undefined;
let reconnect: number | undefined;
let attempts = 0;

// 实时连接可用时才显示角色在线，优先采用服务端推送的状态。
export function isChatOnline(onlineFromApi?: boolean) {
  return chatConnected.value && (clientChatOnline.value ?? onlineFromApi ?? false);
}

// 发送当前会话与最新游标，不重建账号的连接。
function sync() {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(current));
}

// 连接同源通知服务，失败后退避重连。
function connect() {
  const userId=clientAccount.value?.id;
  if (!userId || socket) return;
  const url = new URL('/api/v1/ws', location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(url);
  let upgraded = false;
  socket = ws;
  ws.onopen = () => {
    upgraded = true;
    if (socket === ws) sync();
  };
  ws.onmessage = ({ data }) => {
    if (socket !== ws || clientAccount.value?.id!==userId) return;
    let event: ClientChatUpdate | ClientAccountUpdate | ClientFeedbackUpdate | ClientChatSocketReady | { type: 'market-updated' } | { type: 'presence'; online: boolean };
    try { event = JSON.parse(data); } catch { return; }
    if (event.type === 'ready') {
      attempts = 0;
      unreadByCharacter.clear();
      for(const {characterId,unreadCount} of event.unread)unreadByCharacter.set(characterId,unreadCount);
      chatConnected.value = true;
      return;
    }
    if(event.type==='market-updated'){
      marketUpdateSequence.value++;
      return;
    }
    if (event.type === 'presence') {
      clientChatOnline.value = event.online === true;
      return;
    }
    if (event.type === 'account') {
      acceptClientAccountUpdate(event.data);
      return;
    }
    if (event.type==='feedback-reply' || event.type==='feedback-status') {
      for (const listener of feedbackListeners) listener(event);
      return;
    }
    if (event.type !== 'chat') return;
    if (event.unreadCount !== undefined) {
      if(event.unreadCount>0)unreadByCharacter.set(event.characterId,event.unreadCount);
      else unreadByCharacter.delete(event.characterId);
    }
    const last=event.messages?.at(-1);
    if (last && current?.characterId === event.characterId && (event.privateMode===undefined || event.privateMode===current.privateMode)) {
      const previous = current.after;
      if (!previous || last.visibleAt > previous.at || (last.visibleAt === previous.at && last.id > previous.id))
        current.after = { at: last.visibleAt, id: last.id };
    }
    for (const listener of listeners) listener(event);
  };
  ws.onclose = ({ code }) => {
    if (socket !== ws) return;
    socket = undefined;
    chatConnected.value = false;
    clientChatOnline.value = null;
    if (clientAccount.value?.id===userId) reconnect = window.setTimeout(async()=>{
      // 浏览器不暴露升级失败的 HTTP 状态，用账号接口确认 401 并尝试续签。
      if (!upgraded || code === 4401) await restoreClientSession(true);
      if (clientAccount.value?.id===userId) connect();
    }, Math.min(30000, 1000 * 2 ** Math.min(attempts++, 5)));
  };
}

// 注销或切换账号时销毁旧连接和游标。
function reset() {
  window.clearTimeout(reconnect);
  const previous = socket;
  socket = undefined;
  previous?.close();
  current = null;
  unreadByCharacter.clear();
  attempts = 0;
  chatConnected.value = false;
  clientChatOnline.value = null;
}

watch(() => clientAccount.value?.id, id => { reset(); if (id) connect(); }, { immediate: true });

/** 监听账号的聊天更新，返回组件卸载时使用的清理函数。 */
export function onChatUpdate(listener: (event: ClientChatUpdate) => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 监听当前账号的反馈状态及客服回复。 */
export function onFeedbackUpdate(listener:(event:ClientFeedbackUpdate)=>void) {
  feedbackListeners.add(listener);
  return ()=>feedbackListeners.delete(listener);
}

/** 从首次 HTTP 历史的最后位置订阅当前会话。 */
export function watchChat(characterId: string, after: ClientChatDeliveryCursor | null, privateMode:boolean) {
  const subscription = { characterId, after, privateMode };
  current = subscription;
  sync();
  return () => {
    if (current === subscription) { current = null; sync(); }
  };
}

// 进入会话或重连时通过当前连接补齐已加载照片的状态。
export function syncChatPhotoStates(characterId:string,ids:string[]) {
  if(ids.length&&chatConnected.value&&current?.characterId===characterId&&socket?.readyState===WebSocket.OPEN){
    socket.send(JSON.stringify({type:'photo-states',characterId,ids}));
  }
}

/** 通过现有连接补齐已经收到的语音卡片状态。 */
export function syncChatVoiceStates(characterId:string,ids:string[]) {
  if(ids.length&&chatConnected.value&&current?.characterId===characterId&&socket?.readyState===WebSocket.OPEN){
    socket.send(JSON.stringify({type:'voice-states',characterId,ids}));
  }
}
