import type pg from 'pg';
import type { ClientAccountRealtimeState, ClientAccountUpdate } from '@aip/contracts';
import { readClientAccountRealtimeState } from './account-overview.js';

type Peer={send: (packet: string)=>Promise<void>; drop: ()=>void};
type Watch={peers:Map<Peer,ClientAccountRealtimeState|undefined>; timer?:NodeJS.Timeout; reading:boolean; dirty:boolean};

// 连接首次收到实时小快照，后续只发有变化的字段组。
function accountPacket(state:ClientAccountRealtimeState, previous?:ClientAccountRealtimeState):ClientAccountUpdate|undefined {
  const {asOf,localDay,assets,quota,membership,trialEndsAt,marketPendingRequests,languagePreference}=state;
  const data:ClientAccountUpdate['data']={asOf};
  if (localDay!==previous?.localDay) data.localDay=localDay;
  if (JSON.stringify(assets)!==JSON.stringify(previous?.assets)) data.assets=assets;
  if (JSON.stringify(quota)!==JSON.stringify(previous?.quota)) data.quota=quota;
  if (JSON.stringify(membership)!==JSON.stringify(previous?.membership)) data.membership=membership;
  if (trialEndsAt!==previous?.trialEndsAt) data.trialEndsAt=trialEndsAt;
  if (marketPendingRequests!==previous?.marketPendingRequests) data.marketPendingRequests=marketPendingRequests;
  if (languagePreference && (languagePreference.language!==previous?.languagePreference?.language ||
    languagePreference.languageRevision!==previous.languagePreference.languageRevision)) data.languagePreference=languagePreference;
  return Object.keys(data).length>1 ? {type:'account',data} : undefined;
}

// 同一 API 副本上的同账号连接共享一次快照读取和会员期限刷新。
export function createAccountSocketUpdates(pool: pg.Pool) {
  const watches=new Map<string,Watch>();

  // 合并快速连续的通知，按读取顺序推送账号状态。
  async function refresh(userId: string) {
    const watch=watches.get(userId);
    if (!watch) return;
    if (watch.reading) {watch.dirty=true;return;}
    watch.reading=true;
    clearTimeout(watch.timer);
    const started=performance.now();
    try {
      const {state,refreshIn}=await readClientAccountRealtimeState(pool,userId);
      if (watches.get(userId)!==watch) return;
      await Promise.all([...watch.peers].map(async ([peer,previous])=>{
        const packet=accountPacket(state,previous);
        if (!packet) return;
        try {
          await peer.send(JSON.stringify(packet));
          if (watch.peers.has(peer)) watch.peers.set(peer,state);
        } catch { peer.drop(); }
      }));
      if (watches.get(userId)===watch) {
        watch.timer=setTimeout(()=>{void refresh(userId);},Math.max(50,refreshIn-(performance.now()-started)+10));
        watch.timer.unref();
      }
    } catch {
      for (const peer of watch.peers.keys()) peer.drop();
    } finally {
      watch.reading=false;
      if (watch.dirty && watches.get(userId)===watch) {
        watch.dirty=false;
        void refresh(userId);
      }
    }
  }

  // 新连接先接收一次最新快照，关闭后释放对应观察。
  function subscribe(userId: string,peer:Peer) {
    const watch:Watch=watches.get(userId)??{peers:new Map(),reading:false,dirty:false};
    watches.set(userId,watch);
    watch.peers.set(peer,undefined);
    void refresh(userId);
    return ()=>{
      watch.peers.delete(peer);
      if (!watch.peers.size && watches.get(userId)===watch) {
        clearTimeout(watch.timer);
        watches.delete(userId);
      }
    };
  }

  return {refresh,subscribe};
}
