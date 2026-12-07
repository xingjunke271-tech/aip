import type pg from 'pg';
import { defaultLimits } from '../text/ai-service.js';
import type { TaskScope } from './task-concurrency.js';

// 未领取的客户端回复在开始执行前没有截止时间。
export const pendingAITaskDeadlineSql = "(deadline_at>statement_timestamp() or (kind='client-chat' and deadline_at is null))";

// 任务列表和详情直接展示持久化的优先级。
export const aiTaskPrioritySql = "case when queue_priority<10 then 'high' else 'normal' end as priority";

/** 读取同一模型类别的有效等待人数和执行人数。 */
export async function readAIQueueStats(db: pg.Pool, scope: TaskScope) {
  const { rows: [counts] } = await db.query<{ waiting: number; running: number }>(`select count(*) filter(where status='queued')::int as waiting,
      count(*) filter(where status='running')::int as running
    from ai_tasks where queue_scope=$1 and status in ('queued','running') and ${pendingAITaskDeadlineSql}
  `,[scope]);
  return counts;
}

/** 在该类型的接纳锁内读取同一等待队列的基础和优先可用名额。 */
export async function readAIWaitingCapacity(db: pg.PoolClient, scope: TaskScope) {
  const { rows: [row] } = await db.query<{ waiting: number; capacity: number; priority_capacity: number }>(`
    select t.waiting,coalesce((s.limits->>'capacity')::int,$2) as capacity,
      coalesce((s.limits->>'priorityCapacity')::int,$3) as priority_capacity
    from (
      select count(*)::int as waiting from ai_tasks
      where queue_scope=$1 and status='queued' and ${pendingAITaskDeadlineSql}
    ) t left join ai_settings s on s.id=$1
  `,[scope,defaultLimits.capacity,defaultLimits.priorityCapacity]);
  const {waiting,capacity,priority_capacity}=row!;
  return { ordinary:Math.max(0,capacity-waiting),priority:Math.max(0,capacity+priority_capacity-waiting) };
}
