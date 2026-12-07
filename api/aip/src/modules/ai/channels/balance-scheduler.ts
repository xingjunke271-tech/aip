import type pg from 'pg';
import {balanceKinds,nextBalanceRefresh,refreshModelBalances} from './ai-balances.js';
// 在独立 Worker 中调度余额刷新，数据库租约控制跨副本领取。
export function startBalanceScheduler(pool:pg.Pool){
  let closing=false;let timer:NodeJS.Timeout|undefined;let running:Promise<void>|undefined;
  // 只刷新已到期通道，查询失败同样等待四小时，不触发立即重试风暴。
  async function run(){try{for(const kind of balanceKinds){if(closing)return;await refreshModelBalances(pool,kind);}if(!closing)timer=setTimeout(wake,Math.max(1000,await nextBalanceRefresh(pool)-Date.now()));}catch{console.error(JSON.stringify({event:'ai_balance_schedule_failed'}));if(!closing)timer=setTimeout(wake,60000);}}
  // 避免本进程内同时运行多轮调度。
  function wake(){if(closing||running)return;running=run().finally(()=>{running=undefined;});}
  timer=setTimeout(wake,1000);
  return {
    // 停止定时调度并等待正在进行的余额查询结束。
    async close(){closing=true;clearTimeout(timer);await running;},
  };
}
