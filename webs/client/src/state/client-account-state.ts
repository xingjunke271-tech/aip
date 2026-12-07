import { clientText } from '../locales/client';
import type { ClientAccountOverview, ClientAccountRealtimeState, ClientAccountUpdate } from '@aip/contracts';
import { computed, ref, shallowReadonly, shallowRef, watch } from 'vue';
import { acceptClientLanguagePreference, clientAccount, fetchClientOverview } from '../api/client-api';

const snapshot=shallowRef<ClientAccountOverview>();
const realtime=shallowRef<ClientAccountRealtimeState>();
const pending=ref(false);
const error=ref('');
let epoch=0;
let request:Promise<void>|undefined;
let fallback:number|undefined;

export const accountRealtime=shallowReadonly(realtime);
export const accountOverview=computed(()=>{
  const full=snapshot.value;
  const live=realtime.value;
  if (!full || !live) return full;
  return {...full,...live,assets:{...full.assets,...live.assets}};
});
export const accountCheckInToday=computed(()=>{
  const full=snapshot.value;
  const day=realtime.value?.localDay;
  return full && (!day || full.localDay===day) ? full.checkIn : undefined;
});
export const accountOverviewError=shallowReadonly(error);
export const accountOverviewLoading=computed(()=>pending.value || (!!clientAccount.value && !snapshot.value && !error.value));

// 接收当前会话的账号快照，忽略迟到的旧响应。
function acceptClientOverview(value:ClientAccountOverview) {
  if (!clientAccount.value || (snapshot.value && value.asOf<snapshot.value.asOf)) return;
  window.clearTimeout(fallback);
  snapshot.value=value;
  const {asOf,localDay,membership,trialEndsAt,quota,marketPendingRequests,languagePreference,assets:{stars,gifted,paid,withdrawable,tickets}}=value;
  acceptClientAccountUpdate({asOf,localDay,membership,trialEndsAt,quota,marketPendingRequests,languagePreference,assets:{stars,gifted,paid,withdrawable,tickets}});
  error.value='';
}

// 应用实时账户字段，保留 HTTP 已读取的商品、背包及签到数据。
export function acceptClientAccountUpdate(data:ClientAccountUpdate['data']) {
  const current=realtime.value;
  if (!clientAccount.value) return;
  if (data.languagePreference) acceptClientLanguagePreference(data.languagePreference);
  if (current && data.asOf<current.asOf) return;
  const assets=data.assets??current?.assets;
  const quota=data.quota??current?.quota;
  const localDay=data.localDay??current?.localDay;
  if (!assets || !quota || !localDay) return;
  realtime.value={asOf:data.asOf,localDay,assets,quota,
    marketPendingRequests:data.marketPendingRequests??current?.marketPendingRequests??0,
    membership:data.membership===undefined ? current?.membership??null : data.membership,
    trialEndsAt:data.trialEndsAt===undefined ? current?.trialEndsAt??null : data.trialEndsAt};
  window.clearTimeout(fallback);
}

// 通过唯一读取接口刷新账号，所有调用共享正在进行的请求。
export function refreshClientOverview() {
  if (!clientAccount.value) return Promise.resolve();
  const scope=epoch;
  const before=snapshot.value;
  return request??=(async()=>{
    pending.value=true;
    error.value='';
    try {
      const {data}=await fetchClientOverview();
      if (epoch===scope) acceptClientOverview(data);
    } catch (failure) {
      if (epoch===scope && snapshot.value===before) error.value=failure instanceof Error?failure.message:clientText('账号信息暂时无法加载');
    } finally {
      if (epoch===scope) {pending.value=false;request=undefined;}
    }
  })();
}

// 操作完成后通过 HTTP 同步背包、签到记录或套餐，不依赖实时通知到达。
export async function updateClientOverview<T>(action:()=>Promise<T>):Promise<T> {
  const scope=epoch;
  const result=await action();
  if (epoch===scope) {
    await request;
    if (epoch===scope) await refreshClientOverview();
  }
  return result;
}

watch(()=>clientAccount.value?.id,id=>{
  epoch++;
  window.clearTimeout(fallback);
  snapshot.value=undefined;
  realtime.value=undefined;
  error.value='';
  pending.value=false;
  request=undefined;
  if (id) fallback=window.setTimeout(()=>{void refreshClientOverview();},1200);
},{flush:'sync',immediate:true});
