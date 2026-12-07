import type { ClientAccountOverview, ClientAffinity, ClientAssetOperation, ClientAssetResult, ClientChatConversation, ClientChatDeliveryCursor, ClientChatHistory, ClientChatMessage, ClientChatState, ClientAccount, ClientFeedbackDetail, ClientFeedbackMessage, ClientFeedbackSummary, PublicCharacter } from '@aip/contracts';
import type { CheckInStatus, CommerceOffer, CommerceOrder } from '@aip/contracts';
import type { ClientMarketAction,ClientMarketFilter,ClientMarketOffer } from '@aip/contracts';
import type { ClientRankingBoard,ClientRankingPeriod,ClientRankings } from '@aip/contracts';
import type { ClientLanguagePreference,ClientLocale } from '@aip/contracts';
import type { ClientChatMemory, ClientChatProfile, ClientChatSettings, ClientChatVoiceState, ClientPrivateCompanion } from '@aip/contracts';
import type { ClientAlbumPhoto,ClientChatPhotoOffer,ClientChatPhotoSelection,ClientChatPhotoSubmission } from '@aip/contracts';
import { computed, shallowRef } from 'vue';
import { clientLanguage, setClientLanguage } from '../locales/client-language';
import { authText } from '../locales/auth';

const accountStorageKey = 'aip-client-account';
const signedOutStorageKey = 'aip-client-signed-out';

// 区分已确认退出和尚未探测过的浏览器会话。
function readSignedOut() {
  try { return localStorage.getItem(signedOutStorageKey) === '1'; }
  catch { return false; }
}

let signedOut = readSignedOut();

// 读取上次已登录账号的界面资料，缓存只用于展示和路由判断。
function readCachedAccount(): ClientAccount | null {
  try {
    const value = JSON.parse(localStorage.getItem(accountStorageKey) ?? 'null') as ClientAccount | null;
    if (!value || typeof value.id !== 'string' || !value.id || typeof value.email !== 'string'
      || (value.nickname !== null && typeof value.nickname !== 'string')
      || (value.avatarUrl !== null && typeof value.avatarUrl !== 'string')
      || (value.gender !== null && value.gender !== '男' && value.gender !== '女')
      || typeof value.emailVerified !== 'boolean') return null;
    return value;
  } catch { return null; }
}

export const clientAccount = shallowRef(signedOut ? null : readCachedAccount());
export const clientProfilePending = computed(() => {
  const account = clientAccount.value;
  return !!account && (!account.nickname?.trim() || !account.gender);
});

/** 为聊天和道具操作生成在局域网 HTTP 下也可用的幂等标识。 */
export function newClientRequestId() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 15) | 64; bytes[8] = (bytes[8]! & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

// 获取当前角色可用的拍照预设与券价版本。
export function readClientPhotoOffer(characterId:string) {
  return request<{data:ClientChatPhotoOffer}>(`chat/${characterId}/photos/offer`);
}

// 用同一确认请求标识提交拍照或解锁照片卡片。
export function submitClientPhoto(characterId:string,requestId:string,version:number,selection:ClientChatPhotoSelection,privateMode?:boolean) {
  return request<ClientChatPhotoSubmission>(`chat/${characterId}/photos`,{requestId,version,selection,privateMode});
}

// 分页获取当前账号心动相册中的已完成照片。
export function readClientAlbum(characterId?:string,before?:string) {
  const query=new URLSearchParams();
  if(characterId)query.set('characterId',characterId);
  if(before)query.set('before',before);
  return request<{data:ClientAlbumPhoto[];characters?:{id:string;name:string}[];pagination:{nextCursor:string|null}}>('album?'+query);
}

// 生成经账号鉴权的同源原图或下载地址。
export function clientPhotoUrl(id:string,download=false) {
  return '/api/v1/album/'+encodeURIComponent(id)+'/content'+(download?'?download=1':'');
}

// 下载受保护的原图，遇到旧会话票据时仅续签并重试一次。
export async function downloadClientPhoto(id:string) {
  const version=authVersion;
  const controller=new AbortController();
  const timeout=window.setTimeout(()=>controller.abort(),15000);
  try{
    const fetchPhoto=()=>fetch(clientPhotoUrl(id,true),{credentials:'same-origin',signal:controller.signal});
    let response=await fetchPhoto();
    if(response.status===401&&version===authVersion){
      await refreshSession();
      if(version===authVersion)response=await fetchPhoto();
    }
    if(!response.ok||!response.headers.get('Content-Type')?.startsWith('image/'))throw new Error(authText('failed'));
    const name=response.headers.get('Content-Disposition')?.match(/filename="([a-zA-Z0-9.-]+)"/)?.[1]??'photo';
    const image=await response.blob();
    if(version!==authVersion)throw new Error(authText('failed'));
    const url=URL.createObjectURL(image);
    const link=document.createElement('a');
    link.href=url;
    link.download=name;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }finally{
    window.clearTimeout(timeout);
  }
}

/** 确认购买或送礼，原请求超时时可沿用同一编号。 */
export function submitClientAssetOperation(requestId:string,operation:ClientAssetOperation,privateMode?:boolean) {
  return request<{data:ClientAssetResult}>('assets/operations',{requestId,operation,privateMode});
}

// 统一获取账号的会员、钱包、背包与签到状态。
export function fetchClientOverview() { return request<{data:ClientAccountOverview}>('commerce'); }

/** 读取会员市场或账号自己的交易记录。 */
export function readClientMarket(view:'market'|'mine',page:number,kind:ClientMarketFilter) {
  const query=new URLSearchParams({view,page:String(page),kind,language:clientLanguage.value});
  return request<{data:ClientMarketOffer[];member:boolean;seller:boolean;pagination:{nextPage:number|null}}>('market?'+query.toString());
}

/** 按榜单、周期和语言读取实际排名及本人攻略成绩。 */
export function readClientRankings(board:ClientRankingBoard,period:ClientRankingPeriod,page:number) {
  const query=new URLSearchParams({board,period,page:String(page),language:clientLanguage.value});
  return request<ClientRankings>('rankings?'+query.toString());
}

/** 按请求编号提交市场挂牌、申请、共享或付款操作。 */
export function submitClientMarketAction(requestId:string,action:ClientMarketAction) {
  return request<{data:{offerId:string;characterId:string}}>('market/operations',{requestId,action});
}

// 使用原报价版本和幂等标识确认订单。
export function submitCheckout(requestId: string, offer: CommerceOffer) {
  return request<{data:CommerceOrder}>('commerce/checkout',{requestId,offerId:offer.id,version:offer.version});
}

// 分页读取本账号的充值和会员订单。
export function listCommerceOrders(page: number) {
  return request<{data:CommerceOrder[];pagination:{hasNext:boolean}}>('commerce/orders?page='+page);
}

// 领取本人当日签到奖励。
export function submitClientCheckIn() { return request<{data:CheckInStatus}>('commerce/check-in',{}); }
let restored = false;
let restoring: Promise<void> | undefined;
let refreshing: Promise<void> | undefined;
let loggingOut = false;
let authVersion = 0;
const credentialWrites = new Set(['auth/login', 'auth/register', 'auth/refresh', 'auth/password', 'auth/logout']);
let credentialRequests: Promise<unknown> = Promise.resolve();

// 更新登录状态及浏览器快照。登录与续签凭证始终由服务端 Cookie 管理。
function setClientAccount(account: ClientAccount | null) {
  const current=clientAccount.value;
  if(account && current?.id===account.id && (current.languageRevision??0)>(account.languageRevision??0)){
    account={...account,language:current.language,languageRevision:current.languageRevision};
  }
  try {
    if (account) {
      const { id, email, nickname, avatarUrl, gender, emailVerified, language, languageRevision } = account;
      localStorage.setItem(accountStorageKey, JSON.stringify({ id, email, nickname, avatarUrl, gender, emailVerified, language, languageRevision }));
    } else localStorage.removeItem(accountStorageKey);
  } catch { /* 存储不可用时仍可使用本次会话。 */ }
  clientAccount.value = account;
  if(account?.language)setClientLanguage(account.language);
}

// 向同源客户端接口发起请求并显示可读错误。
async function fetchClientRequest<T>(path: string, body: object | undefined, method: string): Promise<T> {
  const multipart = body instanceof FormData;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), multipart ? 60000 : 12000);
  try {
    const response = await fetch('/api/v1/' + path, {
      credentials: 'same-origin',
      signal: controller.signal,
      headers: { language: clientLanguage.value, ...(body && !multipart ? { 'Content-Type': 'application/json' } : {}) },
      method,
      ...(multipart ? { body } : body ? { body: JSON.stringify(body) } : {}),
    }).catch(() => { throw Object.assign(new Error(authText('network')), { status: 0 }); });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) {
      const error = new Error(result?.error?.message ?? authText('failed'));
      throw Object.assign(error, { status: response.status, code: result?.error?.code, requestId:result?.requestId });
    }
    return result as T;
  } finally { window.clearTimeout(timeout); }
}

// 顺序处理会话 Cookie 的写入，防止旧的续签响应覆盖改密后签发的凭证。
function sendRequest<T>(path: string, body?: object, method = body ? 'POST' : 'GET'): Promise<T> {
  const version = authVersion;
  const execute = async () => {
    if ((path === 'auth/me' || path === 'auth/refresh') && (signedOut || readSignedOut() || loggingOut || version !== authVersion)) {
      throw new DOMException('会话恢复已停止', 'AbortError');
    }
    return fetchClientRequest<T>(path, body, method);
  };
  if (!credentialWrites.has(path)) return execute();
  const next = credentialRequests.then(async () => {
    if (navigator.locks) return await navigator.locks.request('aip-client-session', execute);
    return await execute();
  });
  credentialRequests = next.catch(() => undefined);
  return next;
}

// 在同一标签页内合并续签请求。服务暂时不可用时保留本地账号状态。
function refreshSession() {
  const version=authVersion;
  return refreshing??=sendRequest<{data:ClientAccount}>('auth/refresh',{}).then(({data})=>{
    if (authVersion===version) { setClientAccount(data); restored=true; }
  }).catch(error=>{
    if (authVersion===version && error.status===401) clearClientSession();
    throw error;
  }).finally(()=>{refreshing=undefined;});
}

// 受保护的请求遇到过期票据时先续签，然后只重试一次。
async function request<T>(path: string, body?: object, method = body ? 'POST' : 'GET'): Promise<T> {
  const version=authVersion;
  const userId=clientAccount.value?.id;
  try { return await sendRequest<T>(path,body,method); }
  catch (failure) {
    if ((failure as {status?:number}).status!==401 || authVersion!==version || signedOut || loggingOut || (path!=='auth/me' && !clientAccount.value)) throw failure;
    await refreshSession();
    if (authVersion!==version || (path!=='auth/me' && userId!==clientAccount.value?.id)) throw failure;
    try { return await sendRequest<T>(path,body,method); }
    catch (retryFailure) {
      if (authVersion===version && (retryFailure as {status?:number}).status===401) clearClientSession();
      throw retryFailure;
    }
  }
}

// 从服务端恢复客户端会话，并忽略旧请求返回的过期状态。
export function restoreClientSession(force = false) {
  if (signedOut || loggingOut || (restored && !force)) return Promise.resolve();
  if (restoring) return restoring;
  const version = authVersion;
  restoring = request<{ data: ClientAccount }>('auth/me').then(result => {
    if (authVersion === version) { setClientAccount(result.data); restored = true; }
  }).catch(error => {
    if (authVersion === version && error.status === 401) clearClientSession();
  }).finally(() => { restoring = undefined; });
  return restoring;
}

// 注册或登录后应用服务器返回的账号状态。
export async function authenticate(mode: 'login' | 'register', body: object) {
  const payload=mode==='register'?{...body,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone}:body;
  await refreshing?.catch(()=>undefined);
  const { data } = await sendRequest<{ data: ClientAccount }>('auth/' + mode, payload);
  authVersion++;
  restored = true;
  signedOut = false;
  try { localStorage.removeItem(signedOutStorageKey); } catch { /* 本页仍可继续使用登录状态。 */ }
  setClientAccount(data);
}

// 保存当前账号的首次资料并刷新本地账号状态。
export async function completeClientProfile(profile: { nickname: string; gender: '男' | '女' }) {
  const version = authVersion;
  const { data } = await request<{ data: ClientAccount }>('auth/profile', profile);
  if (version === authVersion) setClientAccount(data);
}

// 保存昵称、性别和可选的新头像，更新当前账号的资料。
export async function updateClientProfile(profile: { nickname: string; gender: NonNullable<ClientAccount['gender']> }, avatar?: File) {
  const version = authVersion;
  const userId = clientAccount.value?.id;
  const form = new FormData();
  form.append('nickname', profile.nickname);
  form.append('gender', profile.gender);
  if (avatar) form.append('avatar', avatar);
  const { data } = await request<{ data: ClientAccount }>('account/profile', form);
  if (version === authVersion && userId === data.id && clientAccount.value?.id === userId) setClientAccount(data);
}

// 清除本地会话并忽略尚未完成的旧账号响应。
function clearClientSession(persist = true) {
  authVersion++;
  restored = true;
  signedOut = true;
  if(persist){
    try { localStorage.setItem(signedOutStorageKey, '1'); } catch { /* 本页仍会停止恢复会话。 */ }
  }
  setClientAccount(null);
}

// 其他标签页退出时同步结束会话，随后登录时恢复会话恢复能力。
window.addEventListener('storage', event => {
  if(event.key!==signedOutStorageKey)return;
  if(readSignedOut()){
    if(!signedOut)clearClientSession(false);
  }else if(signedOut){
    signedOut=false;
    restored=false;
  }
});

// 修改当前账号密码，由服务端更新当前浏览器的会话凭证。
export async function changeClientPassword(currentPassword: string, newPassword: string) {
  await request<{ data: true }>('auth/password', { currentPassword, newPassword });
}

// 撤销当前会话后清空本地账号状态。
export async function endClientSession() {
  loggingOut=true;
  try {
    await refreshing?.catch(()=>undefined);
    await sendRequest('auth/logout', {});
    clearClientSession();
  } finally { loggingOut=false; }
}

// 按发现页筛选分页读取公开角色或本人收藏。
export function discoverCharacters(query: URLSearchParams) {
  return request<{ data: PublicCharacter[]; pagination: { nextPage: number | null } }>('discovery/characters?' + query);
}

// 设置当前账号对角色的收藏状态。
export function setCharacterFavorite(id: string, favorited: boolean) {
  return request<{ data: { favorited: boolean } }>('discovery/characters/' + encodeURIComponent(id) + '/favorite', { favorited }, 'PUT');
}

// 提交反馈表单与随附截图。
export function createFeedback(form: FormData) {
  return request<{ data: { id: string } }>('feedback', form);
}

// 分页查询本人提交过的反馈。
export function listFeedback(page: number) {
  return request<{ data: ClientFeedbackSummary[]; nextPage: number | null }>('feedback?page=' + page);
}

// 读取本人反馈详情和一页可见留言。
export function getFeedback(id: string, before?: string) {
  return request<{ data: ClientFeedbackDetail }>('feedback/' + encodeURIComponent(id) +
    (before ? '?before=' + encodeURIComponent(before) : ''));
}

// 向本人反馈发送文字留言。
export function sendFeedbackReply(id: string, content: string) {
  return request<{ data: ClientFeedbackMessage; status: ClientFeedbackSummary['status']; updatedAt?: string }>('feedback/' + encodeURIComponent(id) + '/replies', { content });
}


/** 读取当前账号已有的聊天会话。 */
export function listClientChats() {
  return request<{ data: ClientChatConversation[] }>('chat');
}

/** 分页读取当前账号持有的私人伴侣。 */
export function listPrivateCompanions(page: number) {
  return request<{data:ClientPrivateCompanion[];pagination:{nextPage:number|null}}>('chat/companions?page='+page);
}

/** 确认使用一张心动券升级当前角色为私人伴侣。 */
export function upgradeClientCompanion(characterId: string) {
  return request<{data:{affinity:ClientAffinity}}>('chat/'+encodeURIComponent(characterId)+'/companion',{});
}

/** 读取会话最新消息、较早历史或断线期间的新消息。 */
export function readClientChat(characterId: string, cursor?: {before:string}|{after:string}) {
  const query=cursor ? '?'+new URLSearchParams(cursor).toString() : '';
  return request<{ data: ClientChatHistory }>('chat/' + encodeURIComponent(characterId) + query);
}

/** 打开或创建会话，并由服务端按条件登记角色开场。 */
export function openClientChatConversation(characterId: string) {
  return request<{ data: {opened:boolean} }>('chat/' + encodeURIComponent(characterId) + '/open',undefined,'POST');
}

/** 读取聊天角色及其已发布的详细资料。 */
export function readClientChatProfile(characterId:string) {
  return request<{data:ClientChatProfile}>('chat/'+encodeURIComponent(characterId)+'/profile');
}

/** 读取当前会话处理状态和最近一轮的已读回执。 */
export function readClientChatState(characterId:string) {
  return request<{data:ClientChatState&{readThrough:ClientChatDeliveryCursor|null;readMessageIds?:string[]}}>('chat/'+encodeURIComponent(characterId)+'/state');
}

/** 保存当前账号与角色的私密模式开关。 */
export function saveClientPrivateMode(characterId:string,enabled:boolean) {
  return request<{data:{privateMode:boolean}}>('chat/'+encodeURIComponent(characterId)+'/private-mode',{enabled},'PUT');
}

/** 用客户端消息 ID 幂等提交文字消息。 */
export function sendClientChat(characterId: string, id: string, text: string, privateMode:boolean, recording?: { blob: Blob; durationMs: number }) {
  const path='chat/'+encodeURIComponent(characterId)+'/messages';
  let body:object={id,text,privateMode};
  if(recording){
    const form=new FormData();
    form.set('id',id);form.set('text',text);form.set('durationMs',String(recording.durationMs));form.set('privateMode',String(privateMode));
    form.set('recording',recording.blob,'recording');
    body=form;
  }
  return request<{ data: { taskId: string | null; online: boolean; pendingReplyCount: number; message: ClientChatMessage } }>(path,body);
}

/** 返回聊天录音的同源鉴权播放地址。 */
export function clientVoiceUrl(id:string){return '/api/v1/chat/voice/'+encodeURIComponent(id)+'/content';}

/** 查询当前账号的接收语音和自动解锁偏好。 */
export function readClientChatSettings(){return request<{data:ClientChatSettings}>('chat/settings');}

/** 保存当前账号变更的聊天偏好。 */
export function saveClientChatSettings(patch:Partial<ClientChatSettings>){return request<{data:ClientChatSettings}>('chat/settings',patch,'PUT');}

/** 确认解锁指定聊天语音卡片。 */
export function unlockClientChatVoice(id:string){return request<{data:ClientChatVoiceState}>('chat/voice/'+encodeURIComponent(id)+'/unlock',{},'POST');}

/** 保存用户实际查看到的角色回复位置。 */
export function markClientChatRead(characterId: string, messageId: string) {
  return request<{ data: { unreadCount: number; readThrough:ClientChatDeliveryCursor|null } }>('chat/' + encodeURIComponent(characterId) + '/read', { messageId });
}

/** 查询与该角色的共同记忆。 */
export function listClientChatMemories(characterId: string, privateMode: boolean) {
  return request<{ data: ClientChatMemory[] }>('chat/' + encodeURIComponent(characterId) + '/memories?privateMode=' + privateMode);
}

/** 按当前版本删除共同记忆。 */
export function deleteClientChatMemory(characterId: string, memoryId: string, version: number) {
  return request<{ data: { id: string } }>('chat/' + encodeURIComponent(characterId) + '/memories/' + encodeURIComponent(memoryId),{version},'DELETE');
}

/** 应用当前账号的语言偏好，并忽略比当前版本更旧的推送或响应。 */
export function acceptClientLanguagePreference(preference:ClientLanguagePreference){
  const account=clientAccount.value;
  if(!account||preference.languageRevision<(account.languageRevision??0))return;
  if(account.language===preference.language&&account.languageRevision===preference.languageRevision&&clientLanguage.value===preference.language)return;
  setClientAccount({...account,...preference});
}

// 登录账号先保存服务端偏好，游客仅保存本机选择，失败不切换语言。
export async function saveClientLanguage(language:ClientLocale){
  const user=clientAccount.value?.id;const version=authVersion;
  if(!user){setClientLanguage(language);return;}
  if(clientAccount.value?.language===language){setClientLanguage(language);return;}
  const {data}=await request<{data:ClientLanguagePreference}>('auth/language',{language});
  if(version===authVersion&&clientAccount.value?.id===user)acceptClientLanguagePreference(data);
}

/** 读取接口返回的稳定业务错误码，供页面决定恢复操作。 */
export function clientErrorCode(error:unknown) {
  return error && typeof error==="object" && "code" in error && typeof error.code==="string" ? error.code : undefined;
}
