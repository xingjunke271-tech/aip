import type pg from 'pg';
import type { Queue } from 'bullmq';
import type { TaskScope } from './task-concurrency.js';

export const AI_WAKE_CHANNEL='aip:ai:queue-wake';

// BullMQ 仅投递类型级唤醒信号，不携带任务内容或指定要领取的任务。
export async function notifyAITasks(queue:Pick<Queue,'add'>,scope:TaskScope) {
  await queue.add('wake',{scope},{attempts:3,backoff:{type:'exponential',delay:1000}});
}

// 通知成功后清除对应发件箱标记，失败仍保留数据库中的排队任务。
export async function notifySubmittedTask(pool:pg.Pool,queue:Pick<Queue,'add'>,scope:TaskScope,id:string) {
  try {
    await notifyAITasks(queue,scope);
    await pool.query("update ai_tasks set wake_pending=false where id=$1 and status='queued'",[id]);
  }catch{console.error(JSON.stringify({event:'ai_wake_pending',scope,id}));}
}
