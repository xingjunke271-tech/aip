<script setup lang="ts">
import { clientText as ct } from '../../locales/client';

import { computed, nextTick, onActivated, onDeactivated, onUnmounted, ref, watch } from 'vue';
import type { ChatPhotoSize, ClientAffinity, ClientChatConversation, ClientChatDeliveryCursor, ClientChatMessage, ClientChatPhotoState, ClientChatProfile, ClientChatState, ClientChatUpdate, ClientChatVoiceState } from '@aip/contracts';
import chatLimits from '@aip/contracts/chat-limits.json';
import affinityStages from '@aip/contracts/affinity-stages.json';
import { clientAccount, clientPhotoUrl,clientVoiceUrl,markClientChatRead, newClientRequestId, openClientChatConversation, readClientChat, readClientChatProfile, readClientChatState, sendClientChat,unlockClientChatVoice,upgradeClientCompanion } from '../../api/client-api';
import { accountOverview, accountRealtime, refreshClientOverview, updateClientOverview } from '../../state/client-account-state';
import { chatConnected, clientChatOnline, isChatOnline, onChatUpdate, syncChatPhotoStates, syncChatVoiceStates, watchChat } from '../../api/client-chat-socket';
import { clientLanguage } from '../../locales/client-language';
import { discoveryRegion, discoveryText } from '../../locales/discovery';
import { showClientToast } from '../../state/client-toast';
import ClientButton from '../../components/ClientButton.vue';
import ClientDialog from '../../components/ClientDialog.vue';
import { showClientPurchase } from '../../state/client-purchase-dialog';
import ClientPopover from '../../components/ClientPopover.vue';
import ProgressStages from '../../components/ProgressStages.vue';
import ClientAssetsPanel from '../../components/ClientAssetsPanel.vue';
import UiIcon from '../../components/UiIcon.vue';
import ClientAccountAvatar from '../../components/ClientAccountAvatar.vue';
import ChatMemoryDialog from './ChatMemoryDialog.vue';
import ChatRewardEffects from './ChatRewardEffects.vue';
import ChatPhotoDialog from './ChatPhotoDialog.vue';
import ChatPhotoProgress from './ChatPhotoProgress.vue';
import ClientPhotoPreview from '../../components/ClientPhotoPreview.vue';
import ChatSettingsDialog from './ChatSettingsDialog.vue';
import ChatVoiceInput from './ChatVoiceInput.vue';
import ChatVoiceBubble from './ChatVoiceBubble.vue';

type VoiceDraft = { id: string; blob: Blob; durationMs: number; text: string; source: string };
const messageLimit = 4000;

const props = defineProps<{ characterId: string; character?: ClientChatConversation; profileError: string }>();
const emit = defineEmits<{ opened: [id:string]; preview: [id: string, patch: Partial<ClientChatConversation>]; retryProfile: [] }>();
const characterId = props.characterId;
const character = computed(() => props.character);
const active = ref(false);
const loaded = ref(false);
const messages = ref<ClientChatMessage[]>([]);
const cursor = ref<string | null>(null);
const scroller = ref<HTMLElement>();
const draft = ref('');
const voiceInput = ref(false);
const voiceDraft = ref<VoiceDraft>();
const sendingVoiceId = ref<string>();
const playingVoice = ref<string>();
const voiceUnlockOpen = ref(false);
const voiceUnlockId = ref<string>();
const voiceUnlockBusy = ref(false);
const voiceUnlockError = ref('');
const voiceCard=computed(()=>messages.value.find(message=>message.id===voiceUnlockId.value));
const voiceTicketsLow=computed(()=>(voiceCard.value?.voice?.cost??0)>(accountRealtime.value?.assets.tickets??Infinity));
const settingsOpen = ref(false);
const privateMode = ref<boolean>();
const callPreviewOpen = ref(false);
const typing = ref(false);
const sending = ref(false);
const loading = ref(false);
const fetchingOlder = ref(false);
const historyError = ref(false);
const detailError = ref(false);
const quotaEmpty=ref(false);
const awaiting = ref(false);
const pendingReplyCount = ref(0);
let stateRevision = 0;
const highlighted = ref('');
const locatingQuote = ref(false);
const heading=ref<HTMLElement>();
const rewardEffects=ref<InstanceType<typeof ChatRewardEffects>>();
const giftsOpen=ref(false);
const giftBusy=ref(false);
const affinityOpen=ref(false);
const companionAnchor=ref<HTMLElement>();
const companionOpen=ref(false);
const companionBusy=ref(false);
watch(affinityOpen,open=>{if(!open)companionOpen.value=false;});
const profileOpen=ref(false);
const profileCoverFailed=ref(false);
const profile=ref<ClientChatProfile>();
const profileCharacter=computed(()=>profile.value??character.value);
const profileInitial=computed(()=>Array.from(profileCharacter.value?.name.trim()??'')[0]);
const profileDetails=computed(()=>profile.value?.details);
const profileLoading=ref(false);
const profileLoadError=ref(false);
const profileRegion=computed(()=>discoveryRegion(profileDetails.value?.countryRegion??null));
const profileIntro=computed(()=>profileDetails.value?.publicDescription.trim()||profileDetails.value?.signature.trim());
let profileRequest=0;
watch(()=>profileCharacter.value?.coverUrl,()=>{profileCoverFailed.value=false;});
const memoryOpen=ref(false);
const photoOpen=ref(false);
const photoCard=ref<ClientChatMessage>();
const photoPreview=ref<ClientChatMessage>();
const photoPreviewOpen=ref(false);
const photoPending=computed(()=>messages.value.some(message=>message.photo==='pending'));
const earlyPhotoStates=new Map<string,ClientChatPhotoState>();

// 按原图比例预留缩略图空间，同时限制气泡的最大宽高。
function photoThumbnailStyle(size?:ChatPhotoSize|null){
  if(!size)return;
  return {width:`${Math.min(220,260*size.width/size.height)}px`,'--chat-photo-ratio':`${size.width} / ${size.height}`};
}

// 拍照未解锁或已有生成任务时直接提示，其他情况打开确认弹窗。
function openPhoto(card?:ClientChatMessage){
  if(photoLocked.value){
    showClientToast(ct('好感度达到 30% 后可拍照'));
    return;
  }
  if(photoPending.value){
    showClientToast(ct('该角色已有一张照片正在生成'));
    return;
  }
  photoCard.value=card;
  photoOpen.value=true;
}

// 同时显示拍照记录和生成中气泡，之后合并实时推送。
function photoSubmitted(message:ClientChatMessage,actionMessage?:ClientChatMessage){
  const append=!messages.value.some(item=>item.id===message.id);
  merge(actionMessage?[actionMessage,message]:[message]);
  if(append)emit('preview',characterId,{lastText:message.photo==='ready'?message.text:''});
  if(active.value&&followingLatest)void nextTick(scrollToLatest);
}

// 进入会话、加载较早历史或重连时，用 WS 补齐可能变化的卡片。
function recoverMediaStates(loadedMessages=messages.value){
  if(!active.value||!chatConnected.value)return;
  const pending=loadedMessages.filter(message=>message.photo==='pending'||message.photo==='locked').map(message=>message.id);
  const failed=loadedMessages.filter(message=>message.photo==='failed').map(message=>message.id);
  const ids=[...pending,...failed.reverse()].slice(0,50);
  syncChatPhotoStates(characterId,ids);
  syncChatVoiceStates(characterId,loadedMessages.filter(message=>message.voice&&message.voice.status!=='ready').slice(-50).map(message=>message.id));
}

// 推送更新语音卡片，已可播放的结果不会被迟到的生成状态覆盖。
function applyVoiceStates(states:ClientChatVoiceState[]){
  for(const {id,text,...voice} of states){
    const message=messages.value.find(item=>item.id===id);
    if(!message || (message.voice?.status==='ready' && voice.status!=='ready'))continue;
    message.voice={...message.voice,...voice};
    if(typeof text==='string')message.text=text;
  }
}

// 打开指定语音卡片的费用确认，并获取最新心动券余额。
function openVoice(id:string){
  voiceUnlockId.value=id;
  voiceUnlockError.value='';
  voiceUnlockOpen.value=true;
  void refreshClientOverview();
}

// 确认后提交解锁，后续状态由 WebSocket 更新。
async function confirmVoice(){
  const id=voiceUnlockId.value;
  if(!id||voiceUnlockBusy.value||voiceTicketsLow.value)return;
  const previous=voiceCard.value?.voice;
  voiceUnlockBusy.value=true;
  voiceUnlockError.value='';
  try{
    const {data}=await updateClientOverview(()=>unlockClientChatVoice(id));
    if(voiceCard.value?.voice===previous||data.status==='ready')applyVoiceStates([data]);
    voiceUnlockOpen.value=false;
  }catch(error){voiceUnlockError.value=error instanceof Error?error.message:ct('发送失败，请重试');}
  finally{voiceUnlockBusy.value=false;}
}

// 将照片状态更新到卡片，状态提前到达时等消息正文一起合并。
function applyPhotoStates(states:ClientChatPhotoState[]){
  const loaded=new Map(messages.value.map(message=>[message.id,message]));
  for(const state of states){
    const message=loaded.get(state.id);
    if(message){
      if (!acceptPhotoState(message,state.status,state.photoGeneration)) continue;
      message.photo=state.status;
      if(state.photoSize)message.photoSize=state.photoSize;
      if(state.photoGeneration)message.photoGeneration=state.photoGeneration;
    }
    else{
      earlyPhotoStates.set(state.id,state);
      if(earlyPhotoStates.size>50)earlyPhotoStates.delete(earlyPhotoStates.keys().next().value!);
    }
  }
}

// 保留同一次生成的终态，只让更新的一次提交覆盖失败状态。
function acceptPhotoState(previous:ClientChatMessage | undefined,status:ClientChatMessage['photo'],generation:ClientChatMessage['photoGeneration']) {
  if (!status || (previous?.photo==='ready' && status!=='ready')) return false;
  if (!previous?.photoGeneration) return true;
  if (status==='locked') return false;
  if (status!=='pending') return true;
  const submittedAt=generation?.submittedAt;
  return previous.photo==='failed'
    ? !!submittedAt && submittedAt>previous.photoGeneration.submittedAt
    : !submittedAt || submittedAt>=previous.photoGeneration.submittedAt;
}
const memoryMenuLabel = { 'zh-CN':'共同记忆','zh-TW':'共同記憶',en:'Shared memories',ja:'二人の思い出',ko:'함께한 기억' } as const;
const menu=ref<HTMLDetailsElement>();
const affinity=computed(()=>character.value?.affinity);
const lockedCompanion=computed(()=>affinity.value?.privateRole && !character.value?.ownsCompanion);
const mediaThreshold=affinityStages[2]!.min;
const photoLocked=computed(()=>affinity.value!==undefined && affinity.value.highest<mediaThreshold);
const voiceAllowed=computed(()=>!!character.value?.canSend && (affinity.value?.highest??0)>=mediaThreshold);
const callThreshold=affinityStages[3]!.min;
const callUnlocked=computed(()=>(affinity.value?.highest??0)>=callThreshold);
const affinityPercent=computed(()=>affinity.value ? affinity.value.current.toFixed(1) + '%' : undefined);
const companionEligible=computed(()=>!!character.value?.canSend && affinity.value?.current===100 && !affinity.value.privateRole);
const companionTickets=computed(()=>accountRealtime.value?.assets.tickets);
const affinityStageColor=computed(()=>affinity.value ? affinityStages[affinity.value.stage - 1]?.color : undefined);
const giftSentLabel = { 'zh-CN': '送出', 'zh-TW': '送出', en: 'Sent', ja: 'プレゼントを贈りました', ko: '선물 보냄' } as const;
const defaultGiftIcons = [
  ['暖心咖啡', '☕'], ['心动巧克力', '🍫'], ['心意玫瑰', '🌹'],
  ['星光花束', '💐'], ['时光音乐盒', '🎶'], ['星愿项链', '💎'],
] as const;
const giftIcons = computed(() => {
  const icons = new Map<string, string>(defaultGiftIcons);
  for (const gift of accountOverview.value?.assets.gifts ?? []) icons.set(gift.name, gift.icon);
  return icons;
});
// 仅对当前可见会话的真实增量播放好感度动画，不回放首次加载的数值。
watch(()=>affinity.value?.current,(current,previous)=>{
  if (!active.value || !loaded.value || previous===undefined || current===undefined || current<=previous || document.visibilityState!=='visible') return;
  const delta=Math.round((current-previous)*10)/10;
  void nextTick(()=>{if(active.value)rewardEffects.value?.playAffinity(delta);});
});
let catalogRequested=false;
watch(giftsOpen,open=>{ if (open) { catalogRequested=true; void refreshClientOverview(); } });
watch(messages,rows=>{
  if (catalogRequested || accountOverview.value || !rows.some(message=>message.type==='gift' && !displayGift(message.text)?.icon)) return;
  catalogRequested=true;
  void refreshClientOverview();
});

// 识别礼物正文中的方括号标记，用于显示图标和数量。
function displayGift(text: string) {
  const [, name, quantity] = text.match(/^\[(.+)\](?:\s+(×\d+))?$/) ?? [];
  if (name) return { icon: giftIcons.value.get(name), name, quantity };
}

const replyLimitReached = computed(() => pendingReplyCount.value >= chatLimits.pendingReplyLimit);
const blocked = computed(() => !loaded.value || sending.value || !character.value?.canSend || replyLimitReached.value);
const waitingForReply = computed(() => awaiting.value && messages.value.at(-1)?.role === 'user');
const online = computed(() => !!character.value?.canSend && isChatOnline(character.value.online));
const showTyping = computed(() => online.value && typing.value);
const loadErrorText = computed(() => detailError.value || historyError.value ? ct('聊天记录加载失败') : props.profileError);
const timedMessages = computed(() => {
  const dateFormat = new Intl.DateTimeFormat(clientLanguage.value, { year:'numeric',month:'long',day:'numeric' });
  const timeFormat = new Intl.DateTimeFormat(clientLanguage.value, { hour:'2-digit',minute:'2-digit' });
  let previousDay = '';
  return messages.value.filter(message => message.photo !== 'superseded').map(message => {
    const gift = message.type === 'gift' ? displayGift(message.text) : undefined;
    const sentAt = new Date(message.visibleAt);
    if (!Number.isFinite(sentAt.getTime())) return { message,gift,dateHeading:'',time:'',fullTime:'' };
    const day = dateFormat.format(sentAt);
    const time = timeFormat.format(sentAt);
    const dateHeading = day === previousDay ? '' : day;
    previousDay = day;
    return { message,gift,dateHeading,time,fullTime:day + ' ' + time };
  });
});

// 切换输入方式时保留文字草稿，只在达到历史好感度门槛后进入语音输入。
function toggleVoiceInput() {
  if (!voiceInput.value && !voiceAllowed.value) {
    showClientToast(ct('好感度达到 {0}% 解锁语音消息',mediaThreshold));
    return;
  }
  voiceInput.value=!voiceInput.value;
}

// 释放当前录音草稿占用的播放地址。
function clearVoiceDraft() {
  const recording = voiceDraft.value;
  if (!recording) return;
  if (playingVoice.value === recording.id) playingVoice.value = undefined;
  voiceDraft.value = undefined;
  URL.revokeObjectURL(recording.source);
}

// 先保留录音草稿，识别到文字时自动提交。
function addLocalVoice(blob: Blob, durationMs: number, transcript: string) {
  if (!active.value || !voiceAllowed.value || sendingVoiceId.value) return;
  clearVoiceDraft();
  voiceDraft.value = { id:newClientRequestId(), blob, durationMs, text:transcript.trim(), source:URL.createObjectURL(blob) };
  void sendVoice();
}

// 提交录音和转写，重试沿用草稿的消息 ID。
async function sendVoice() {
  const recording = voiceDraft.value;
  if (!recording || blocked.value || !voiceAllowed.value || !recording.text || recording.text.length > messageLimit) return;
  sendingVoiceId.value=recording.id;
  try { await sendMessage(recording.id,recording.text,recording); }
  finally { sendingVoiceId.value=undefined; }
}
let disposed = false;
let unwatch: (() => void) | undefined;
let latestEvent = 0;
let liveMessageId: string | undefined;
let recovering = false;
let recoveryRequested = false;
let recoveryCursor: { after?: string } | undefined;
let attempted: { text: string; id: string } | undefined;
let readThrough: ClientChatDeliveryCursor | null | undefined;
let markingRead = false;
let savedScroll = 0;
let followingLatest = true;
let openingRequested = false;
let conversationEpoch = 0;
const draftsByMode = new Map<boolean,string>();

// 空会话打开后立即加入列表，后续角色消息通过实时订阅显示。
function requestOpening() {
  if (openingRequested || disposed || !active.value || !loaded.value || !character.value?.canSend
    || messages.value.length || document.visibilityState !== 'visible') return;
  openingRequested = true;
  const epoch=conversationEpoch;
  void openClientChatConversation(characterId).then(({data}) => {
    if (!disposed && epoch===conversationEpoch && data.opened) emit('opened',characterId);
  }).catch(() => { if (epoch===conversationEpoch) openingRequested = false; });
}

// 切回可见页面时检查开场并同步已读。
function handleVisibility() {
  requestOpening();
  void markVisibleReplyRead();
}
watch([active,loaded,()=>character.value?.canSend],requestOpening,{flush:'post'});

// 订阅当前会话，复用已经显示的最后一条消息作为游标。
function subscribe() {
  const last = messages.value.at(-1);
  unwatch = watchChat(characterId, last ? {at:last.visibleAt,id:last.id} : null,privateMode.value===true);
  recoverMediaStates();
}

// 在面板可见时滚到底部，并保存用于下次切换的位置。
function scrollToLatest() {
  const box = scroller.value;
  if (!active.value || !box) return;
  box.scrollTop = box.scrollHeight;
  savedScroll = box.scrollTop;
  followingLatest = true;
}

// 按可见时间和消息 ID 合并，避免提交响应与实时通知重复展示。
function merge(incoming: ClientChatMessage[]) {
  const byId = new Map(messages.value.map(message => [message.id, message]));
  for (const message of incoming) {
    const previous = byId.get(message.id);
    const photoState=earlyPhotoStates.get(message.id);
    const incomingPhoto=photoState?.status??message.photo;
    const incomingGeneration=photoState?.photoGeneration??message.photoGeneration;
    const useIncomingPhoto=acceptPhotoState(previous,incomingPhoto,incomingGeneration);
    const photo=useIncomingPhoto ? incomingPhoto : previous?.photo;
    const photoGeneration=(useIncomingPhoto ? incomingGeneration : undefined)??previous?.photoGeneration;
    const photoSize=photoState?.photoSize??message.photoSize??previous?.photoSize;
    earlyPhotoStates.delete(message.id);
    byId.set(message.id, {
      ...previous,
      ...message,
      ...(photo?{photo}:{}),
      ...(photoSize?{photoSize}:{}),
      ...(photoGeneration?{photoGeneration}:{}),
      read: previous?.read || message.read,
    });
  }
  messages.value = [...byId.values()].sort((a,b) => a.visibleAt < b.visibleAt ? -1 : a.visibleAt > b.visibleAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  if (voiceDraft.value && byId.has(voiceDraft.value.id)) clearVoiceDraft();
}

// 将已读确认应用到当前已加载的消息。
function applyReadReceipts(ids?:string[]) {
  if (!ids?.length) return;
  const confirmed=new Set(ids);
  for (const message of messages.value) if (confirmed.has(message.id)) message.read=true;
}

// 同步服务端确认的已读位置，迟到的响应不能覆盖更新的位置。
function advanceReadThrough(cursor:ClientChatDeliveryCursor|null|undefined) {
  if (cursor===undefined) return;
  if (!readThrough || cursor && (cursor.at>readThrough.at || cursor.at===readThrough.at && cursor.id>readThrough.id)) {
    readThrough=cursor;
  }
}

// 更新会话处理状态，消息正文始终由独立的消息数据维护。
function applyState(state:ClientChatState) {
  stateRevision++;
  typing.value=state.typing;
  awaiting.value=state.awaiting;
  pendingReplyCount.value=state.pendingReplyCount;
}

// 只保留角色资料和各模式的草稿，历史、已读和在途响应跟随会话重新加载。
function applyPrivateMode(enabled:boolean) {
  if (privateMode.value===enabled) return;
  if (privateMode.value!==undefined) draftsByMode.set(privateMode.value,draft.value);
  draft.value=draftsByMode.get(enabled)??'';
  privateMode.value=enabled;
  conversationEpoch++;
  stateRevision++;
  unwatch?.();
  unwatch=undefined;
  messages.value=[];
  cursor.value=null;
  liveMessageId=undefined;
  readThrough=undefined;
  recoveryCursor=undefined;
  recoveryRequested=false;
  attempted=undefined;
  highlighted.value='';
  openingRequested=false;
  earlyPhotoStates.clear();
  voiceInput.value=false;
  clearVoiceDraft();
  playingVoice.value=undefined;
  memoryOpen.value=photoOpen.value=photoPreviewOpen.value=voiceUnlockOpen.value=giftsOpen.value=false;
  giftBusy.value=false;
  loaded.value=loading.value=historyError.value=detailError.value=quotaEmpty.value=false;
  typing.value=awaiting.value=false;
  pendingReplyCount.value=0;
  emit('preview',characterId,{lastText:''});
  if (active.value) void loadDetail();
}

// 打开或重连时通过 HTTP 同步处理状态，不读取聊天历史。
async function syncState() {
  const version=stateRevision;
  const epoch=conversationEpoch;
  const {data}=await readClientChatState(characterId);
  if (disposed || epoch!==conversationEpoch) return;
  if (version===stateRevision && privateMode.value!==(data.privateMode??false)) {
    applyPrivateMode(data.privateMode??false);
    return;
  }
  if (version===stateRevision) applyState(data);
  advanceReadThrough(data.readThrough);
  applyReadReceipts(data.readMessageIds);
}

// 将本会话的实时消息合入已读取的历史，后台会话保留原滚动位置。
function applyChat(event: ClientChatUpdate) {
  if (disposed || event.characterId !== characterId) return;
  if (!loaded.value) return;
  if (event.privateMode!==undefined && event.privateMode!==privateMode.value) {
    if (event.state) void syncState().catch(() => undefined);
    return;
  }
  if(event.voices){applyVoiceStates(event.voices);return;}
  if(event.photos){
    applyPhotoStates(event.photos);
    return;
  }
  latestEvent++;
  if (event.messages?.length) {
    merge(event.messages);
    liveMessageId=messages.value.at(-1)?.id;
  }
  advanceReadThrough(event.readThrough);
  applyReadReceipts(event.readMessageIds);
  if (event.state) applyState(event.state);
  if (!active.value) return;
  void nextTick(() => {
    if (followingLatest) scrollToLatest();
    void markVisibleReplyRead();
  });
}

// 打开或手动重试时读取详情，成功后按最后一条消息订阅增量。
async function loadDetail() {
  if (loading.value) return;
  const wasLive=chatConnected.value;
  loading.value = true;
  detailError.value = false;
  const snapshot = latestEvent;
  const epoch = conversationEpoch;
  try {
    const { data } = await readClientChat(characterId);
    if (disposed || epoch!==conversationEpoch) return;
    const enabled=data.privateMode??false;
    if (privateMode.value!==undefined && privateMode.value!==enabled) {
      applyPrivateMode(enabled);
      return;
    }
    privateMode.value=enabled;
    merge(data.messages);
    cursor.value = data.beforeMessageId??null;
    loaded.value=true;
    const last=data.messages.at(-1);
    if (epoch>0) emit('preview',characterId,{lastText:last?.type==='image' && last.photo!=='ready' ? '' : last?.text??''});
    if (!liveMessageId || snapshot===latestEvent) liveMessageId=last?.id;
    if (active.value) {
      subscribe();
      await nextTick(scrollToLatest);
      await syncState();
      void markVisibleReplyRead();
    }
  } catch {
    if (!disposed && epoch===conversationEpoch) detailError.value = true;
  } finally {
    if (!disposed && epoch===conversationEpoch) {
      loading.value = false;
      if (loaded.value && chatConnected.value && (!wasLive || recoveryRequested)) {
        recoveryCursor??={after:liveMessageId};
        if (active.value) void recoverMissedMessages();
      }
    }
  }
}

// 断线期间的已交付消息通过 HTTP 补齐，与连接期间的新消息按 ID 合并。
async function recoverMissedMessages() {
  if (!active.value || !loaded.value || disposed) return;
  if (recovering || loading.value) { recoveryRequested=true; return; }
  recoveryRequested=false;
  recovering=true;
  const snapshot=latestEvent;
  const epoch=conversationEpoch;
  const gap=recoveryCursor??={after:liveMessageId};
  let after=gap.after;
  detailError.value=false;
  try {
    do {
      const {data}=await readClientChat(characterId,after?{after}:undefined);
      if (disposed || !active.value || epoch!==conversationEpoch) return;
      if ((data.privateMode??false)!==privateMode.value) { applyPrivateMode(data.privateMode??false); return; }
      const existing=new Set(messages.value.map(message=>message.id));
      merge(snapshot===latestEvent ? data.messages : data.messages.filter(message=>!existing.has(message.id)));
      gap.after=data.messages.at(-1)?.id??gap.after;
      if (!after) cursor.value=data.beforeMessageId??null;
      if (snapshot===latestEvent) liveMessageId=data.messages.at(-1)?.id??liveMessageId;
      after=data.nextAfterMessageId??undefined;
    } while (after);
    await syncState();
    await nextTick();
    if (!active.value) return;
    if (followingLatest) scrollToLatest();
    void markVisibleReplyRead();
    if (!recoveryRequested && chatConnected.value) recoveryCursor=undefined;
  } catch {
    if (!disposed && epoch===conversationEpoch) detailError.value=true;
  } finally {
    recovering=false;
    if (recoveryRequested && chatConnected.value && active.value && !disposed) void recoverMissedMessages();
  }
}

// 在顶部加入更早的消息，并补偿新增高度，保持当前看到的位置。
async function loadOlder() {
  const before = cursor.value;
  const box = scroller.value;
  if (!active.value || loading.value || !before || fetchingOlder.value || !box) return;
  fetchingOlder.value = true;
  const epoch=conversationEpoch;
  historyError.value = false;
  try {
    const { data } = await readClientChat(characterId, {before});
    if (disposed || !active.value || epoch!==conversationEpoch) return;
    if ((data.privateMode??false)!==privateMode.value) { applyPrivateMode(data.privateMode??false); return; }
    const anchor = box.scrollTop;
    const height = box.scrollHeight;
    const present = new Set(messages.value.map(message => message.id));
    merge(data.messages.filter(message => !present.has(message.id)));
    recoverMediaStates(data.messages);
    cursor.value = data.beforeMessageId??null;
    await nextTick();
    if (active.value && epoch===conversationEpoch) {
      box.scrollTop = anchor + (box.scrollHeight - height);
      savedScroll = box.scrollTop;
    }
  } catch {
    if (!disposed && epoch===conversationEpoch) historyError.value = true;
  } finally { fetchingOlder.value = false; }
}

// 滚到顶部时加载历史，按钮同时保留给键盘操作。
function onScroll() {
  const box = scroller.value;
  if (!active.value || !box) return;
  savedScroll = box.scrollTop;
  followingLatest = box.scrollHeight - box.scrollTop - box.clientHeight < 72;
  if (!historyError.value && box.scrollTop <= 24) void loadOlder();
  void markVisibleReplyRead();
}

// 仅在前台查看实际进入视口的回复后推进已读。
async function markVisibleReplyRead() {
  if (disposed || !active.value || markingRead || readThrough===undefined || document.visibilityState !== 'visible' || !scroller.value) return;
  const box = scroller.value.getBoundingClientRect();
  const errorBottom=scroller.value.querySelector('.chat-load-error')?.getBoundingClientRect().bottom??0;
  const top = Math.max(box.top, errorBottom, 0);
  const bottom = Math.min(box.bottom, window.visualViewport?.height ?? window.innerHeight);
  if (bottom <= top) return;
  for (let index = messages.value.length - 1; index >= 0; index--) {
    const item = messages.value[index];
    if (!item || item.role !== 'assistant') continue;
    if (readThrough && (item.visibleAt < readThrough.at || (item.visibleAt === readThrough.at && item.id <= readThrough.id))) return;
    const rect = document.getElementById(`chat-message-${item.id}`)?.getBoundingClientRect();
    if (!rect || Math.min(rect.bottom, bottom) - Math.max(rect.top, top) < Math.min(20, rect.height)) continue;
    const version = latestEvent;
    const epoch=conversationEpoch;
    markingRead = true;
    try {
      const { data } = await markClientChatRead(characterId, item.id);
      if (epoch!==conversationEpoch) return;
      advanceReadThrough(data.readThrough??{at:item.visibleAt,id:item.id});
      if (!disposed && version === latestEvent) emit('preview', characterId, { unreadCount: data.unreadCount });
    } catch {
      return;
    } finally { markingRead = false; }
    void nextTick(markVisibleReplyRead);
    return;
  }
}

// 引用较早的消息时继续加载历史，直到找到原消息或到达历史起点。
async function locateQuote(id: string) {
  if (!active.value || locatingQuote.value || fetchingOlder.value) return;
  locatingQuote.value = true;
  try {
    while (!disposed && active.value && cursor.value && !messages.value.some(message => message.id === id)) {
      const before = cursor.value;
      await loadOlder();
      if (cursor.value === before) break;
    }
    if (disposed || !active.value) return;
    highlighted.value = id;
    await nextTick();
    document.getElementById(`chat-message-${id}`)?.scrollIntoView({ block: 'center' });
  } finally { locatingQuote.value = false; }
}

// 送礼结算成功后播放飞行动画、更新好感度，并按消息 ID 合并结果。
async function applyGift(value:ClientAffinity,message?:ClientChatMessage,effect?:{icon:string;origin?:{x:number;y:number}}) {
  giftsOpen.value=false;
  if(active.value)rewardEffects.value?.playGift(effect?.icon??(message?displayGift(message.text)?.icon:undefined)??'🎁',effect?.origin);
  if (character.value && value.current >= (character.value.affinity?.current ?? 0)) {
    emit('preview', characterId, { affinity: value });
  }
  if (!message || messages.value.some(item => item.id === message.id)) return;
  merge([message]);
  if (messages.value.at(-1)?.id === message.id) awaiting.value=true;
  await nextTick(scrollToLatest);
}

// 为重试保留同一个消息 ID，避免响应丢失时重复发出。
async function send() {
  const text = draft.value;
  if (!text.trim() || blocked.value) return;
  if (attempted?.text !== text) attempted = { text, id: newClientRequestId() };
  const epoch=conversationEpoch;
  if (await sendMessage(attempted.id,text)) {
    if (epoch===conversationEpoch) {
      if (draft.value === text) draft.value = '';
      attempted = undefined;
    }
  }
}

// 文字输入和语音听写复用同一条发送链路和会话状态更新。
async function sendMessage(id: string, text: string, recording?: {blob:Blob;durationMs:number}) {
  quotaEmpty.value=false;
  sending.value = true;
  const version=latestEvent;
  const sentAtRevision=stateRevision;
  const epoch=conversationEpoch;
  try {
    const result = await sendClientChat(characterId,id,text,privateMode.value===true,recording);
    if (disposed || epoch!==conversationEpoch) return false;
    merge([result.data.message]);
    if (sentAtRevision===stateRevision) {
      pendingReplyCount.value=result.data.pendingReplyCount;
      stateRevision++;
    } else void syncState().catch(() => undefined);
    if (version===latestEvent || messages.value.at(-1)?.id===result.data.message.id) awaiting.value=true;
    const patch: Partial<ClientChatConversation> = {};
    if (clientChatOnline.value === null) patch.online = result.data.online;
    if (messages.value.at(-1)?.id === result.data.message.id) patch.lastText = text;
    emit('preview', characterId, patch);
    await nextTick(scrollToLatest);
    return true;
  } catch (failure) {
    if (!disposed && epoch===conversationEpoch) {
      const code=(failure as {code?:string})?.code;
      if (code==='chatPendingLimit') {
        if (sentAtRevision===stateRevision) {
          pendingReplyCount.value=chatLimits.pendingReplyLimit;
          stateRevision++;
        }
        void syncState().catch(() => undefined);
      } else if (active.value) {
        showClientToast(failure instanceof Error ? failure.message : ct('发送失败，请重试'),'error');
      }
      quotaEmpty.value=code==='chatQuotaEmpty';
    }
    return false;
  } finally { sending.value = false; }
}

// 关闭聊天菜单，并在选中角色资料后打开同一角色的资料弹窗。
function closeMenu() {
  if (menu.value) menu.value.open=false;
}

// 在好感度弹窗内打开扣券确认气泡。
function openCompanionConfirm(event: MouseEvent) {
  if (!companionEligible.value || companionBusy.value || !(event.currentTarget instanceof HTMLElement)) return;
  companionAnchor.value=event.currentTarget;
  companionOpen.value=!companionOpen.value;
  if(companionOpen.value)void refreshClientOverview();
}

// 等服务端确认归属后更新好感度和心动券余额。
async function confirmCompanion() {
  if (!companionEligible.value || companionBusy.value || (companionTickets.value??1)<1) return;
  companionBusy.value=true;
  try{
    const {data}=await updateClientOverview(()=>upgradeClientCompanion(characterId));
    if(disposed)return;
    emit('preview',characterId,{affinity:data.affinity,ownsCompanion:true});
    companionOpen.value=false;
  }catch(failure){
    if(active.value)showClientToast(failure instanceof Error?failure.message:ct('操作失败，请稍后重试。'),'error');
    if((failure as {code?:string})?.code==='companionTicketsLow')void refreshClientOverview();
  }finally{companionBusy.value=false;}
}

// 达到默契阶段后打开语音通话的拨出预览。
function openCallPreview() {
  if (!callUnlocked.value) {
    showClientToast(ct('好感度达到 {0}% 解锁语音通话',callThreshold));
    return;
  }
  closeMenu();
  callPreviewOpen.value=true;
}
function openProfile() {
  closeMenu();
  menu.value?.querySelector('summary')?.focus({preventScroll:true});
  profile.value=undefined;
  profileOpen.value=true;
  void loadProfile();
}

// 打开时读取发布资料，加载结果只应用到发起请求的那次弹窗。
async function loadProfile(){
  const request=++profileRequest;
  profileLoading.value=true;
  profileLoadError.value=false;
  try{
    const {data}=await readClientChatProfile(characterId);
    if(request===profileRequest&&profileOpen.value)profile.value=data;
  }catch{
    if(request===profileRequest)profileLoadError.value=true;
  }finally{
    if(request===profileRequest)profileLoading.value=false;
  }
}
function dismissMenu(event:PointerEvent) {
  if (event.target instanceof Node && !menu.value?.contains(event.target)) closeMenu();
}
// 从统一入口重试失败的读取请求，保留已加载的消息和分页游标。
async function retryLoad() {
  if (props.profileError && !character.value) emit('retryProfile');
  if (!loaded.value) {
    await loadDetail();
    return;
  }
  if (detailError.value) await recoverMissedMessages();
  if (!detailError.value && historyError.value) await loadOlder();
}

const removeListener = onChatUpdate(applyChat);
watch(chatConnected, connected => {
  if (!connected) {
    if (loaded.value) recoveryCursor??={after:liveMessageId};
    return;
  }
  recoverMediaStates();
  if (recoveryCursor && active.value) void recoverMissedMessages();
},{flush:'sync'});

// 重新显示已访问的会话，先恢复历史、草稿和滚动，再补齐断线消息。
onActivated(() => {
  active.value = true;
  document.addEventListener('pointerdown',dismissMenu);
  document.addEventListener('visibilitychange', handleVisibility);
  if (!loaded.value) {
    if (!detailError.value) void loadDetail();
    return;
  }
  subscribe();
  void nextTick(() => {
    if (!active.value) return;
    if (followingLatest) scrollToLatest();
    else if (scroller.value) scroller.value.scrollTop = savedScroll;
    void markVisibleReplyRead();
  });
  if (recoveryCursor && chatConnected.value) void recoverMissedMessages();
  else void syncState().then(markVisibleReplyRead).catch(() => undefined);
});

// 离开该会话时释放页面监听和实时订阅，保留面板内的数据。
onDeactivated(() => {
  rewardEffects.value?.clear();
  active.value = false;
  document.removeEventListener('pointerdown',dismissMenu);
  document.removeEventListener('visibilitychange', handleVisibility);
  openingRequested = false;
  unwatch?.();
  unwatch = undefined;
  closeMenu();
  giftsOpen.value = affinityOpen.value = profileOpen.value = memoryOpen.value = false;
  photoOpen.value=photoPreviewOpen.value=false;
  settingsOpen.value=voiceUnlockOpen.value=callPreviewOpen.value=false;
  playingVoice.value=undefined;
});
onUnmounted(() => {
  disposed = true;
  removeListener();
  clearVoiceDraft();
});
</script>

<template>
    <section class="ui-panel chat-panel-live" :class="{'chat-panel-private':privateMode}">
      <ChatRewardEffects ref="rewardEffects" :anchor="heading" />
      <header ref="heading" class="chat-heading" :style="{ '--affinity-stage-color': affinityStageColor }">
        <RouterLink :to="{ name: 'chat' }" class="ui-button ui-button-icon chat-back" :aria-label="ct('返回对话')"><UiIcon name="back" /></RouterLink>
        <component v-if="character" :is="affinity ? 'button' : 'span'" class="chat-heading-avatar"
          :class="{ 'chat-affinity-ring': affinity }" :type="affinity ? 'button' : undefined"
          :aria-label="affinity ? ct('好感度 {0}，查看规则',affinityPercent) : undefined"
          :aria-haspopup="affinity ? 'dialog' : undefined" :style="{ '--affinity-progress': affinityPercent }"
          @click="affinity && (affinityOpen=true)">
          <span class="ui-avatar" aria-hidden="true"><img v-if="character.coverUrl" :src="character.coverUrl" alt="" /><template v-else>{{ character.name.slice(0, 1) }}</template></span>
        </component>
        <div class="chat-heading-name">
          <div class="chat-heading-title" :class="{ 'chat-heading-title-full': companionEligible }">
            <h2>{{ character?.name ?? ct('对话') }}</h2>
            <button v-if="affinityPercent" type="button" class="chat-affinity-value" :class="{ 'chat-affinity-full': affinity?.current === 100 }"
              :aria-label="ct('查看好感度规则，当前 {0}',affinityPercent)" aria-haspopup="dialog" @click="affinityOpen=true">
              <UiIcon name="heart" :size="12" /> {{ affinityPercent }}
            </button>
          </div>
          <span v-if="character?.canSend" class="chat-presence" :class="{ online }" role="status">{{ showTyping ? ct('正在输入…') : online ? ct('在线') : ct('离线') }}</span>
        </div>
        <div v-if="character" class="chat-heading-actions">
          <button v-if="character.canSend" type="button" class="ui-button ui-button-icon chat-call-trigger"
            :class="{ 'chat-call-locked': !callUnlocked }" :aria-label="ct('语音通话')"
            :aria-haspopup="callUnlocked ? 'dialog' : undefined"
            :title="callUnlocked ? ct('语音通话') : ct('好感度达到 {0}% 解锁语音通话',callThreshold)"
            @click="openCallPreview"><UiIcon name="phone" :size="20" /></button>
          <details ref="menu" class="chat-heading-menu" @keydown.esc.stop="closeMenu">
            <summary class="ui-button ui-button-icon" :aria-label="ct('聊天菜单')"><UiIcon name="more" /></summary>
            <div class="chat-heading-options">
              <ClientButton variant="text" @click="openProfile"><UiIcon name="user" :size="16" />{{ ct('角色资料') }}</ClientButton>
              <ClientButton variant="text" @click="closeMenu(); memoryOpen=true"><UiIcon name="book" :size="16" />{{ memoryMenuLabel[clientLanguage] }}</ClientButton>
            </div>
          </details>
        </div>
      </header>
      <div class="chat-history-frame">
        <div ref="scroller" class="chat-history ui-scrollbar" @scroll.passive="onScroll">
          <div v-if="loadErrorText" class="chat-load-error">
            <p class="client-error" role="alert">{{ loadErrorText }}</p>
            <ClientButton variant="text" size="small" @click="retryLoad">{{ ct('重试') }}</ClientButton>
          </div>
          <div class="chat-history-inner" :class="{ 'chat-history-has-draft': voiceDraft }">
            <button v-if="cursor && !historyError" type="button" class="ui-button ui-button-text chat-earlier" :disabled="fetchingOlder" @click="loadOlder">{{ fetchingOlder ? ct('加载中…') : ct('查看更早消息') }}</button>
            <p v-if="loading && !loaded" class="client-muted chat-loading" role="status">{{ ct('正在加载…') }}</p>
            <p v-else-if="loaded && character && !timedMessages.length" class="client-muted">{{ ct('发一条消息，开始对话。') }}</p>
            <template v-for="{ message, gift, dateHeading, time, fullTime } in timedMessages" :key="message.id">
              <div v-if="dateHeading" class="chat-date client-muted">{{ dateHeading }}</div>
              <div :id="`chat-message-${message.id}`" class="chat-message" :class="{ mine: message.role === 'user', 'gift-message': message.type === 'gift', highlighted: highlighted === message.id }">
                <ClientAccountAvatar v-if="message.role === 'user'" class="chat-message-avatar" />
                <span v-else class="ui-avatar chat-message-avatar" aria-hidden="true">
                  <img v-if="character?.coverUrl" :src="character.coverUrl" alt="" />
                  <template v-else>{{ character?.name.slice(0, 1) }}</template>
                </span>
                <div class="chat-message-body" :class="{
                  'chat-message-photo': message.photo,
                  'chat-message-photo-placeholder': message.photo === 'pending' || message.photo === 'locked' || message.photo === 'failed',
                }">
                  <button v-if="message.quote?.text" type="button" class="chat-quote" :disabled="locatingQuote" @click="locateQuote(message.quote.id)">{{ message.quote.text }}</button>
                  <div v-else-if="message.quote" class="chat-quote">{{ ct('原消息不可用') }}</div>
                  <div class="chat-message-line">
                    <div v-if="message.photo" class="chat-photo-card" :class="{ 'chat-photo-ready': message.photo === 'ready' }" :style="message.photo === 'ready' ? photoThumbnailStyle(message.photoSize) : undefined">
                      <a v-if="message.photo === 'ready'" class="chat-photo-image" :href="clientPhotoUrl(message.id)" :aria-label="ct('查看照片')" :aria-description="message.text" aria-haspopup="dialog" @click.exact.prevent="photoPreview=message;photoPreviewOpen=true">
                        <img :src="clientPhotoUrl(message.id)" :alt="message.text" :width="message.photoSize?.width" :height="message.photoSize?.height" loading="lazy" />
                      </a>
                      <button v-else-if="message.photo === 'locked'" class="chat-photo-action" type="button"
                        :aria-label="ct('解锁图片')" aria-haspopup="dialog"
                        :aria-description="message.text.trim() || undefined"
                        :aria-expanded="photoOpen && photoCard?.id === message.id" :disabled="!character?.canSend" @click="openPhoto(message)">
                        <span class="chat-photo-placeholder">
                          <UiIcon name="image-lock" :size="28" />
                          <span v-if="message.text.trim()" class="chat-photo-description">{{ message.text }}</span>
                        </span>
                      </button>
                      <div v-else-if="message.photo === 'failed'" class="chat-photo-failed">
                        <div class="chat-photo-failed-copy" role="status">
                          <span class="chat-photo-failed-icon"><UiIcon name="image" :size="23" /></span>
                          <strong>{{ ct('照片生成失败') }}</strong>
                          <p>{{ ct('心动券已退回') }}</p>
                        </div>
                        <ClientButton size="small" aria-haspopup="dialog" :disabled="!character?.canSend" @click="openPhoto(message)">
                          {{ ct('重新生成') }}
                        </ClientButton>
                      </div>
                      <ChatPhotoProgress v-if="message.photo === 'pending' || message.photo === 'ready'"
                        :status="message.photo" :estimate="message.photoGeneration" :active="active" />
                    </div>
                    <ChatVoiceBubble v-else-if="message.type === 'audio'"
                      :source="message.voice?.status === 'ready' ? message.voice.playbackUrl ?? clientVoiceUrl(message.id) : undefined" :duration-ms="message.voice?.durationMs"
                      :status="message.voice?.status" :estimate="message.voice?.generation" :active="active" :transcript="message.text"
                      :playing="playingVoice === message.id" @play="playingVoice=message.id"
                      @stop="playingVoice === message.id && (playingVoice=undefined)" @unlock="openVoice(message.id)" />
                    <span v-else class="chat-message-text">
                      <template v-if="gift">
                        <span>{{ giftSentLabel[clientLanguage] }} · </span>
                        <span v-if="gift.icon" class="chat-gift-icon" role="img" :aria-label="gift.name" :title="gift.name">{{ gift.icon }}</span>
                        <span v-else>{{ gift.name }}</span>
                        <span v-if="gift.quantity">{{ ' ' + gift.quantity }}</span>
                      </template>
                      <template v-else-if="message.type === 'photo-action'">
                        <span class="chat-photo-mark" role="img" :aria-label="ct('拍照')"><UiIcon name="camera" :size="16" /></span>{{ message.text }}
                      </template>
                      <template v-else>{{ message.text }}</template>
                    </span>
                    <span v-if="time || message.read" class="chat-message-meta">
                      <time v-if="time" :datetime="message.visibleAt" :title="fullTime">{{ time }}</time>
                      <span v-if="message.role === 'user' && message.read" class="chat-read-check" role="img" :aria-label="ct('已读')" :title="ct('已读')"><UiIcon name="check" :size="13" /></span>
                    </span>
                  </div>
                </div>
              </div>
            </template>
            <div v-if="voiceDraft" class="chat-voice-draft">
              <ChatVoiceBubble :source="voiceDraft.source" :duration-ms="voiceDraft.durationMs" :transcript="voiceDraft.text"
                :playing="playingVoice === voiceDraft.id" @play="playingVoice=voiceDraft?.id" @stop="playingVoice === voiceDraft?.id && (playingVoice=undefined)">
                <template #delivery>
                  <small v-if="!voiceDraft.text">{{ ct('未识别到文字，未发送') }}</small>
                  <small v-else-if="voiceDraft.text.length > messageLimit">{{ ct('听写文字超过发送上限') }}</small>
                  <small v-else-if="sendingVoiceId" role="status">{{ ct('正在发送…') }}</small>
                  <button v-else type="button" class="ui-button ui-button-text voice-retry" :disabled="blocked || !voiceAllowed" @click="sendVoice">{{ ct('重试发送') }}</button>
                </template>
              </ChatVoiceBubble>
              <button v-if="!sendingVoiceId" type="button" class="ui-button ui-button-icon voice-draft-remove"
                :aria-label="ct('取消')" @click="clearVoiceDraft"><UiIcon name="close" :size="16" /></button>
            </div>
          </div>
        </div>
      </div>
      <div v-if="character && !character.canSend" class="chat-composer chat-readonly">
        <p class="chat-readonly-notice">
          <UiIcon name="lock" :size="16" />
          {{ ct(lockedCompanion ? '该角色当前不可互动。' : '该角色暂无法聊天，历史消息仍可查看。') }}
        </p>
        <template v-if="lockedCompanion">
          <RouterLink :to="{name:'market'}">{{ ct('查看角色市场') }}</RouterLink>
          <button type="button" class="chat-purchase-trigger" aria-haspopup="dialog"
            @click="showClientPurchase({id:characterId,name:character.name})">{{ ct('申请购买角色') }}</button>
        </template>
      </div>
      <p v-else-if="replyLimitReached" class="chat-notice client-muted" role="status">{{ ct('消息已发送，等待回复…') }}</p>
      <p v-else-if="character?.canSend && !online && waitingForReply" class="chat-notice client-muted" role="status">{{ ct('暂时离开一会儿，回来看到就回复你。') }}</p>
      <p v-if="character?.canSend && quotaEmpty" class="chat-notice">
        <RouterLink :to="{name:'account'}" class="ui-button ui-button-text">{{ ct('补充额度 →') }}</RouterLink>
      </p>
      <div v-if="character?.canSend" class="chat-composer">
        <div class="chat-tools" role="group" :aria-label="ct('聊天工具栏')">
          <ClientButton variant="text" size="small" @click="giftsOpen=true">
            <UiIcon name="gift" :size="16" /> {{ ct('礼物') }}
          </ClientButton>
          <ClientButton variant="text" size="small" :aria-haspopup="photoLocked || photoPending ? undefined : 'dialog'" @click="openPhoto()">
            <UiIcon name="camera" :size="16" /> {{ ct('拍照') }}
          </ClientButton>
          <button type="button" class="ui-button ui-button-icon chat-settings-trigger" :aria-label="ct('聊天设置')"
            aria-haspopup="dialog" @click="settingsOpen=true"><UiIcon name="sliders" :size="22" /></button>
        </div>
        <form class="chat-input ui-field" :class="{ 'chat-input-voice': voiceInput }" @submit.prevent="!voiceInput && send()">
          <button type="button" class="ui-button ui-button-icon" :aria-label="ct(voiceInput ? '切换文字输入' : '切换语音输入')" @click="toggleVoiceInput">
            <UiIcon :name="voiceInput ? 'keyboard' : 'mic'" :size="23" />
          </button>
          <ChatVoiceInput v-if="active" v-show="voiceInput" :disabled="!voiceInput || !voiceAllowed || !!sendingVoiceId" @recorded="addLocalVoice" />
          <template v-if="!voiceInput">
            <input v-model="draft" :maxlength="messageLimit" :aria-label="ct('消息')" :placeholder="ct('发消息…')" />
            <ClientButton type="submit" variant="primary" :disabled="blocked || !draft.trim()" :aria-label="ct('发送')"><UiIcon name="send" :size="18" /></ClientButton>
          </template>
        </form>
        <small v-if="accountRealtime" class="chat-quota client-muted">
          {{ ct('心动券 {0} 张 · 每日 {1} 条 · 永久 {2} 条',accountRealtime.assets.tickets,accountRealtime.quota.daily + accountRealtime.quota.checkIn,accountRealtime.quota.permanent) }}
        </small>
      </div>
      <template v-if="active">
        <ClientDialog v-if="character" v-model="callPreviewOpen" :title="ct('语音通话')" hide-header hide-close class="chat-call-dialog">
          <div class="chat-call-scene">
            <div class="chat-call-avatar" aria-hidden="true">
              <span class="ui-avatar">
                <img v-if="character.coverUrl" :src="character.coverUrl" alt="" />
                <template v-else>{{ character.name.slice(0, 1) }}</template>
              </span>
            </div>
            <div class="chat-call-recipient">
              <h3>{{ character.name }}</h3>
              <p>{{ ct('敬请期待') }}</p>
            </div>
            <button class="ui-button ui-button-icon chat-call-end" type="button" :aria-label="ct('挂断')"
              @click="callPreviewOpen=false"><UiIcon name="phone" :size="24" /></button>
          </div>
        </ClientDialog>
        <ChatSettingsDialog v-if="clientAccount && character?.canSend" :key="clientAccount.id" v-model="settingsOpen"
          :character-id="characterId" :highest="affinity?.highest" :private-mode="privateMode" @private-mode-saved="applyPrivateMode" />
        <ClientDialog v-model="voiceUnlockOpen" :title="ct('解锁语音')" :busy="voiceUnlockBusy">
          <p v-if="voiceCard?.voice?.cost!=null">{{ ct('消耗 {0} 张心动券',voiceCard.voice.cost) }}<template v-if="accountRealtime"> · {{ ct('可用 {0} 张',accountRealtime.assets.tickets) }}</template></p>
          <p v-if="voiceUnlockError" class="client-error" role="alert">{{ voiceUnlockError }}</p>
          <RouterLink v-if="voiceTicketsLow" :to="{name:'account'}" class="ui-button ui-button-text" @click="voiceUnlockOpen=false">{{ ct('心动券不足，去购买') }}</RouterLink>
          <template #footer>
            <ClientButton :disabled="voiceUnlockBusy" @click="voiceUnlockOpen=false">{{ ct('取消') }}</ClientButton>
            <ClientButton variant="primary" :loading="voiceUnlockBusy" :disabled="!voiceCard || voiceTicketsLow" @click="confirmVoice">{{ ct('确认') }}</ClientButton>
          </template>
        </ClientDialog>
        <ClientDialog v-model="giftsOpen" :title="character ? ct('把心意送给{0}',character.name) : ct('送礼物')" :busy="giftBusy">
          <ClientAssetsPanel :key="'gifts-'+privateMode" v-model:busy="giftBusy" :character-id="characterId" :affinity="affinity" :can-send="character?.canSend"
            :private-mode="privateMode" @sent="applyGift" />
        </ClientDialog>
        <ClientDialog v-model="affinityOpen" :title="ct('好感度')" :busy="companionBusy" class="chat-affinity-dialog">
          <ProgressStages v-if="affinity" :current="affinity.current" :highest="affinity.highest" :can-interact="character?.canSend">
            <template #milestone>
              <div class="chat-companion-milestone">
                <strong>100% · {{ affinity.privateRole ? (character?.ownsCompanion ? ct('已成为私人伴侣') : ct('私人伴侣')) : ct('成为私人伴侣') }}</strong>
                <RouterLink v-if="character?.ownsCompanion" :to="{name:'account',query:{tab:'companions'}}"
                  class="ui-button ui-button-text" @click="affinityOpen=false">{{ ct('查看私人伴侣') }}</RouterLink>
                <ClientButton v-else-if="companionEligible" size="small" variant="gold" :disabled="companionBusy"
                  aria-haspopup="dialog" :aria-expanded="companionOpen" @click="openCompanionConfirm">{{ ct('升级为私人伴侣') }}</ClientButton>
              </div>
            </template>
          </ProgressStages>
          <ClientPopover v-model="companionOpen" :anchor="companionAnchor" :title="ct('升级为私人伴侣')" :busy="companionBusy">
            <div class="chat-companion-confirm">
              <p>{{ ct('消耗 {0} 张心动券',1) }}<template v-if="companionTickets!==undefined"> · {{ ct('可用 {0} 张',companionTickets) }}</template></p>
              <RouterLink v-if="companionTickets===0" :to="{name:'account'}" class="ui-button ui-button-text"
                @click="companionOpen=false;affinityOpen=false">{{ ct('心动券不足，去购买') }}</RouterLink>
              <div class="chat-companion-actions">
                <ClientButton size="small" :disabled="companionBusy" @click="companionOpen=false">{{ ct('取消') }}</ClientButton>
                <ClientButton size="small" variant="primary" :loading="companionBusy" :disabled="!companionEligible || companionTickets===0"
                  @click="confirmCompanion">{{ ct('确认升级') }}</ClientButton>
              </div>
            </div>
          </ClientPopover>
        </ClientDialog>
        <ClientDialog v-if="profileCharacter" v-model="profileOpen" class="chat-profile-dialog" :title="ct('角色资料')">
          <div class="chat-profile-layout">
            <div class="chat-profile-cover" aria-hidden="true">
              <img v-if="profileCharacter.coverUrl && !profileCoverFailed" :src="profileCharacter.coverUrl" alt="" loading="lazy" @error="profileCoverFailed=true" />
              <span v-else>{{ profileInitial }}</span>
            </div>
            <div class="chat-profile-info">
              <h3>{{ profileCharacter.name }}</h3>
              <ul v-if="profileDetails" class="chat-profile-details">
                <li v-if="profileDetails.age != null">{{ discoveryText('age',{age:profileDetails.age}) }}</li>
                <li v-if="profileRegion">{{ profileRegion }}</li>
                <li v-if="profileDetails.occupation">{{ profileDetails.occupation }}</li>
              </ul>
              <p v-if="profileIntro" class="chat-profile-intro">{{ profileIntro }}</p>
              <p v-if="profileLoading" class="client-muted chat-profile-status" role="status">{{ ct('正在加载…') }}</p>
              <div v-else-if="profileLoadError" class="chat-profile-status">
                <p role="status">{{ discoveryText('loadFailed') }}</p>
                <ClientButton variant="text" size="small" @click="loadProfile">{{ ct('重试') }}</ClientButton>
              </div>
              <div v-if="profileCharacter.canSend || affinityPercent" class="chat-profile-meta">
                <span v-if="profileCharacter.canSend" class="chat-presence" :class="{ online }">{{ online ? ct('在线') : ct('离线') }}</span>
                <span v-if="affinityPercent" class="chat-profile-affinity">
                  <UiIcon name="heart" :size="15" aria-hidden="true" />
                  {{ ct('好感度') }} <strong>{{ affinityPercent }}</strong>
                </span>
              </div>
            </div>
          </div>
        </ClientDialog>
        <ChatMemoryDialog :key="'memory-'+privateMode" v-model="memoryOpen" :character-id="characterId" :private-mode="privateMode===true" />
        <ChatPhotoDialog v-if="character" :key="'photo-'+privateMode" v-model="photoOpen" :character-id="characterId" :character-name="character.name"
          :card="photoCard" :private-mode="privateMode" @submitted="photoSubmitted" />
        <ClientPhotoPreview v-if="photoPreview" v-model="photoPreviewOpen" :id="photoPreview.id" :character-id="characterId" :description="photoPreview.text" />
      </template>
    </section>
</template>

<style scoped>
.chat-photo-card { display:grid; gap:6px; width:180px; min-width:0; }
.chat-photo-ready { width:195px; }
.chat-photo-card p { margin:0; }
.chat-message-photo .chat-message-line, .chat-photo-ready, .chat-photo-image { border-radius:inherit; }
.chat-photo-image { display:block; overflow:hidden; }
.chat-photo-image img { display:block; width:100%; height:auto; aspect-ratio:var(--chat-photo-ratio, 3 / 4); object-fit:cover; border-radius:inherit; background:var(--surface); }
.chat-photo-action {
  display:grid; place-items:center; width:100%; padding:0; border:0; border-radius:inherit;
  background:transparent; color:#c5afd5;
}
.chat-photo-action:disabled { cursor:default; }
.chat-photo-action:enabled:hover { background:rgb(184 160 238 / 8%); }
.chat-photo-image:focus-visible, .chat-photo-action:focus-visible { outline:2px solid var(--purple); outline-offset:3px; }
.chat-photo-placeholder { display:grid; justify-items:center; gap:8px; min-width:0; max-width:100%; padding-inline:10px; }
.chat-photo-description {
  display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:3; overflow:hidden;
  overflow-wrap:anywhere; font-size:12px; line-height:1.45; text-align:center;
}
.chat-photo-failed {
  display:grid; justify-items:center; align-content:center; gap:14px; padding:16px 10px 34px;
  text-align:center; font-size:13px; line-height:1.45;
}
.chat-photo-failed-copy { display:grid; justify-items:center; gap:5px; }
.chat-photo-failed-copy p { color:var(--muted); font-size:12px; }
.chat-photo-failed-icon {
  display:grid; place-items:center; width:42px; height:42px; margin-bottom:3px;
  border-radius:50%; background:rgb(255 176 186 / 10%); color:var(--ui-danger);
}
.chat-panel-live { display:flex; flex-direction:column; height:var(--chat-height); min-height:300px; padding:0; }
.chat-heading { flex: none; display: flex; align-items: center; gap: 10px; padding: 12px 15px; border-bottom: 1px solid var(--border); }
.chat-heading .chat-heading-avatar {
  display:inline-grid; place-items:center; flex:none; width:52px; height:52px;
  padding:0; border:0; border-radius:50%; color:var(--text);
}
.chat-heading .chat-affinity-value {
  display:inline-flex; flex:none; align-items:center; gap:4px; min-height:23px; padding:1px 7px;
  border:1px solid var(--ui-control-border); border-radius:6px; color:var(--affinity-stage-color,var(--purple)); background:var(--ui-panel-raised);
  font-size:12px; font-variant-numeric:tabular-nums; white-space:nowrap;
}
.chat-heading-name { min-width:0; display:grid; gap:3px; }
.chat-heading-title { min-width:0; display:flex; align-items:baseline; gap:7px; }
.chat-heading-title-full { flex-wrap:wrap; gap:3px 7px; }
.chat-affinity-full { position:relative; }
.chat-affinity-full::after {
  content:''; position:absolute; inset:-1px; border:1px solid currentColor; border-radius:inherit;
  box-shadow:0 0 6px currentColor; opacity:0; pointer-events:none;
  animation:chat-affinity-border-breathe 2.4s ease-in-out infinite;
}
@keyframes chat-affinity-border-breathe {
  0%,100% { opacity:0; }
  50% { opacity:.55; }
}
.chat-affinity-full svg { transform-origin:center; animation:chat-affinity-heartbeat 2.4s ease-in-out infinite; }
@keyframes chat-affinity-heartbeat {
  0%,24%,100% { transform:scale(1); }
  7%,18% { transform:scale(1.3); }
  12% { transform:scale(1.04); }
}
@media (prefers-reduced-motion:reduce) {
  .chat-affinity-full::after, .chat-affinity-full svg { animation:none; }
}
.chat-heading h2 { min-width:0; margin:0; font-size:18px; overflow-wrap:anywhere; }
.chat-presence { color:var(--muted); font-size:11px; font-weight:400; white-space:nowrap; }
.chat-presence::before { content:''; display:inline-block; width:5px; height:5px; margin-inline-end:4px; border-radius:50%; background:currentColor; vertical-align:2px; }
.chat-presence.online { color:#91cfab; }
.chat-heading-actions { display:flex; align-items:center; gap:4px; margin-inline-start:auto; flex:none; }
.chat-call-locked { opacity:.5; }
.chat-heading-menu { position:relative; }
.chat-heading-menu summary { list-style:none; cursor:pointer; }
.chat-heading-menu summary::-webkit-details-marker { display:none; }
.chat-heading-options { position:absolute; z-index:2; inset-inline-end:0; top:calc(100% + 4px); display:grid; min-width:128px; padding:5px; background:var(--ui-panel-raised); border:1px solid var(--border); border-radius:9px; box-shadow:0 8px 24px #0005; }
.chat-heading-options .ui-button { justify-content:flex-start; white-space:nowrap; }
.chat-call-dialog { --ui-dialog-width:360px; --ui-dialog-content-padding:0; }
.chat-call-scene {
  display:grid; justify-items:center; align-content:center; gap:18px; min-height:320px;
  padding:32px 20px 26px; text-align:center;
  background:radial-gradient(ellipse at 50% 23%,#6d508c66,transparent 70%);
}
.chat-call-avatar {
  position:relative; width:92px; height:92px; padding:4px; border:1px solid var(--purple);
  border-radius:50%; box-shadow:0 0 0 8px color-mix(in srgb, var(--purple) 9%, transparent),0 0 0 16px color-mix(in srgb, var(--purple) 3.9%, transparent);
}
.chat-call-avatar > .ui-avatar { width:100%; height:100%; border-radius:50%; font-size:26px; }
.chat-call-recipient { min-width:0; }
.chat-call-recipient h3 { margin:0; font-size:22px; overflow-wrap:anywhere; }
.chat-call-recipient p { margin:5px 0 0; color:var(--muted); font-size:14px; }
.chat-call-scene .chat-call-end {
  width:52px; min-height:52px; margin-top:12px; padding:0; border:0; border-radius:50%; background:#b83c56; color:#fff;
}
.chat-call-end svg { rotate:135deg; }
.chat-profile-dialog { --ui-dialog-width:660px; --ui-dialog-content-padding:0 20px 16px; }
.chat-profile-layout { display:grid; grid-template-columns:minmax(0, 2fr) minmax(0, 3fr); gap:24px; align-items:start; }
.chat-profile-cover {
  position:relative;
  display:grid;
  place-items:center;
  aspect-ratio:3 / 4;
  overflow:hidden;
  border-radius:var(--ui-radius);
  background:var(--surface);
  color:var(--purple);
  font-size:clamp(48px, 16vw, 88px);
  font-weight:600;
}
.chat-profile-cover img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; object-position:50% 35%; }
.chat-profile-info { min-width:0; padding-block:8px; overflow-wrap:anywhere; }
.chat-profile-info h3 { margin:0; font-size:clamp(22px, 5vw, 29px); line-height:1.25; }
.chat-profile-details { display:flex; flex-wrap:wrap; gap:4px 12px; margin:8px 0 0; padding:0; list-style:none; color:var(--muted); font-size:13px; }
.chat-profile-intro { margin:16px 0 0; padding-block-start:14px; border-block-start:1px solid var(--ui-control-border); line-height:1.65; white-space:pre-wrap; }
.chat-profile-status, .chat-profile-status p { margin:10px 0 0; color:var(--muted); font-size:13px; }
.chat-profile-meta { display:flex; align-items:center; gap:8px 14px; flex-wrap:wrap; margin-top:14px; }
.chat-profile-meta .chat-presence { font-size:13px; }
.chat-profile-affinity { display:inline-flex; align-items:center; gap:5px; color:var(--muted); font-size:13px; }
.chat-profile-affinity svg { color:var(--purple); }
.chat-profile-affinity strong { color:var(--text); font-variant-numeric:tabular-nums; }
@media (max-width:767px) {
  .chat-profile-dialog { --ui-dialog-content-padding:0 16px 12px; }
  .chat-profile-layout { grid-template-columns:minmax(0, 1fr); gap:12px; }
  .chat-profile-cover { max-block-size:min(36vh, 270px); max-block-size:min(36dvh, 270px); }
  .chat-profile-cover img { object-fit:contain; object-position:center; }
  .chat-profile-info { padding-block:0 4px; }
}
.chat-load-error { position:sticky; inset-block-start:0; z-index:3; display:flex; align-items:center; gap:10px; padding:8px 15px; background:var(--surface); }
.chat-load-error .client-error { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.chat-load-error :deep(.ui-button) { flex-shrink: 0; }
.chat-affinity-dialog { --ui-dialog-width:420px; --ui-dialog-content-padding:0 16px 14px; }
.chat-companion-milestone {
  display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:6px;
  padding:8px 10px; color:var(--gold); border:1px solid #8a6d5066; border-radius:8px; font-size:13px;
}
.chat-companion-confirm { display:grid; gap:8px; font-size:13px; }
.chat-companion-confirm p { margin:0; }
.chat-companion-actions { display:flex; gap:8px; }
.chat-companion-actions > :last-child { flex:1; }
.chat-back { display: none; }
.chat-history-frame { position:relative; flex:1 1 auto; min-height:0; display:flex; flex-direction:column; isolation:isolate; }
.chat-history { z-index:0; flex: 1 1 auto; min-height: 0; overflow: auto; overflow-anchor: none; overscroll-behavior: contain; }
.chat-history-inner { display: flex; flex-direction: column; gap: 12px; padding: 14px; }
.chat-history-has-draft { min-height:100%; box-sizing:border-box; }
.chat-loading { animation: show-chat-loading .2s step-end; }
@keyframes show-chat-loading { from { opacity:0; } to { opacity:1; } }
.chat-earlier { align-self: center; }
.chat-date { align-self: center; margin: 5px 0; font-size: 12px; }
.chat-message { align-self:flex-start; display:flex; align-items:flex-start; gap:8px; max-width:88%; }
.chat-message-avatar { flex:none; width:30px; height:30px; border-radius:8px; font-size:13px; }
.chat-message.mine .chat-message-avatar { border-radius:50%; }
.chat-message-line { display: flex; align-items: flex-end; justify-content: space-between; gap: 9px; }
.chat-message-text { min-width: 0; }
.chat-photo-mark { display:inline-flex; margin-inline-end:5px; vertical-align:-3px; }
.chat-message-meta { display: inline-flex; align-items: center; gap: 3px; flex: none; margin-bottom: 1px; color: var(--muted); font-size: 11px; line-height: 1; font-variant-numeric: tabular-nums; white-space: nowrap; }
.chat-read-check { display: inline-flex; color: #d6c3f6; }
.chat-message.mine { align-self:flex-end; flex-direction:row-reverse; }
.chat-message-body { min-width:0; padding:10px 13px; border:1px solid var(--ui-control-border); border-radius:3px 12px 12px; background:var(--ui-panel-raised); white-space:pre-wrap; overflow-wrap:anywhere; }
.chat-message-photo { padding:0; }
.chat-message-photo .chat-message-line { position:relative; width:fit-content; max-width:100%; }
.chat-message-photo .chat-message-meta {
  position:absolute; inset-inline-end:5px; inset-block-end:5px; margin:0; padding:4px 7px;
  border-radius:999px; background:rgb(0 0 0 / 60%); color:#fff; pointer-events:none;
}
.chat-message-photo-placeholder {
  display:grid; width:195px; aspect-ratio:3 / 4;
  background:linear-gradient(145deg, var(--ui-panel-raised), var(--surface));
}
.chat-message-photo-placeholder .chat-message-line { display:grid; grid-template-columns:minmax(0,1fr); width:100%; align-items:stretch; }
.chat-message-photo-placeholder .chat-photo-card { width:100%; border-radius:inherit; }
.chat-message-photo-placeholder .chat-message-meta { background:transparent; color:var(--muted); }
.chat-quote { display: block; max-width: 100%; margin: 0 0 7px; padding: 3px 8px; border: 0; border-inline-start: 2px solid currentColor; background: transparent; color: var(--muted); font-size: 12px; text-align: start; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chat-message.highlighted .chat-message-body { box-shadow: 0 0 0 1px var(--ui-control-border); }
.mine .chat-message-body { border-radius:12px 3px 12px 12px; background:#4b3a60; }
.gift-message .chat-message-body { border-color:#b8965a66; background:#3a2c41; }
.chat-gift-icon { font-size:18px; line-height:1; vertical-align:-2px; }
.chat-notice { margin: 0; padding: 2px 15px; font-size: 13px; }
.chat-composer { position:relative; flex:none; display:grid; gap:6px; padding:8px 13px 10px; border-top:1px solid var(--border); background:var(--ui-panel-raised); border-radius:0 0 var(--ui-radius) var(--ui-radius); }
.chat-readonly {
  display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:6px 10px;
  padding:24px 13px; color:color-mix(in srgb,var(--purple) 40%,var(--muted)); font-size:12px;
}
.chat-readonly-notice { display:flex; align-items:center; gap:10px; margin:0; }
.chat-readonly-notice svg { flex:none; }
.chat-purchase-trigger { padding:0; border:0; background:transparent; font:inherit; cursor:pointer; }
.chat-readonly :is(a,.chat-purchase-trigger) { color:var(--purple); }
.chat-readonly :is(a,.chat-purchase-trigger):is(:hover,:focus-visible) { text-decoration:underline; text-underline-offset:3px; }
.chat-tools { display:flex; align-items:center; gap:8px; }
.chat-tools .ui-button { min-height:32px; padding-inline:4px; gap:5px; }
.chat-settings-trigger { margin-inline-start:auto; }
.chat-input { display:grid; grid-template-columns:auto minmax(0,1fr) auto; gap:8px; }
.chat-input-voice { grid-template-columns:auto minmax(0,1fr); }
.voice-retry { min-height:24px; padding:0; font-size:12px; }
.chat-voice-draft {
  position:sticky; inset-block-end:12px; z-index:2; align-self:flex-end; margin-block-start:auto;
  display:flex; align-items:flex-start; gap:8px; box-sizing:border-box; max-width:min(100%,420px);
  padding:6px 9px; border:1px solid var(--ui-control-border); border-radius:12px;
  background:var(--ui-panel-raised); box-shadow:0 4px 16px #0005;
}
.chat-voice-draft :deep(.voice-transcript) { max-height:min(9em,25dvh); overflow:auto; }
.voice-draft-remove { flex:none; width:30px; min-height:30px; padding:0; }
.chat-quota { font-size:11px; }
.chat-panel-private {
  --purple:#f1aac1;
  --surface:#23161f;
  --border:#503144;
  --muted:#b28b9e;
  --ui-panel-raised:#362130;
  --ui-control-border:#57364b;
  overflow:hidden;
  background:radial-gradient(ellipse at 50% 0%,#532735 0%,transparent 70%),#1d131c;
}
.chat-panel-private .chat-history {
  --ui-scrollbar-thumb:#6b3a53;
  --ui-scrollbar-thumb-hover:#935975;
}
.chat-panel-private .chat-history-frame::after {
  content:"";
  position:absolute;
  inset:0;
  z-index:1;
  pointer-events:none;
  box-shadow:inset 0 0 0 1px #e684adc7,inset 0 0 16px #db648c73;
  animation:private-frame-breathe 4.6s ease-in-out infinite;
}
.chat-panel-private :is(.chat-heading,.chat-composer) { border-color:#553245; background:#291923; }
.chat-panel-private .chat-message-body { color:#f5e2eb; }
.chat-panel-private .mine:not(.gift-message) .chat-message-body { border-color:#82506a; background:#633650; color:#fff0f5; }
@keyframes private-frame-breathe {
  0%,100% { box-shadow:inset 0 0 0 1px #cb648a80,inset 0 0 8px #cc527738; }
  50% { box-shadow:inset 0 0 0 1px #ffc1d7,inset 0 0 24px #ef719abf; }
}
@media (prefers-reduced-motion: reduce) { .chat-panel-private .chat-history-frame::after { animation:none; } }
@media (max-width: 700px) {
  .chat-back { display: inline-flex; }
  .chat-panel-live { border:0; border-radius:0; }
  .chat-heading { gap:4px; padding:calc(4px + env(safe-area-inset-top, 0px)) 8px 4px; }
  .chat-heading .chat-heading-avatar { display:none; }
  .chat-heading-name { display:flex; align-items:center; gap:6px; }
  .chat-heading-title { flex-wrap:nowrap; align-items:center; }
  .chat-heading h2 { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .chat-composer { padding-bottom:calc(10px + env(safe-area-inset-bottom, 0px)); border-radius:0; }
  .chat-readonly { padding-bottom:calc(24px + env(safe-area-inset-bottom, 0px)); }
  .chat-message { max-width:94%; }
  .chat-history-inner { padding:11px; }
}
</style>
