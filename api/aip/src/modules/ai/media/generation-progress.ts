import type pg from 'pg';

const defaultDurationMs = 60_000;

/** 按同类型、同模型通道最近十次成功任务的时间估算从提交到交付的耗时。 */
export async function estimateMediaDuration(db: Pick<pg.Pool,'query'>, scope: 'image'|'image-edit'|'speech', modelId: string | undefined, model: string | undefined) {
  if (!modelId || !model) return defaultDurationMs;
  const { rows: [row] } = await db.query<{ mean_ms: number | null }>(`
    select round(avg(extract(epoch from (finished_at-created_at))*1000))::int as mean_ms
    from (
      select created_at,finished_at from ai_tasks where status='completed' and ${scope==='speech' ? "queue_scope='speech'" : "queue_scope in ('image','image-edit')"}
        and queue_scope=$1 and input->>'modelId'=$2 and input->>'expectedModel'=$3 and finished_at>created_at
      order by finished_at desc nulls last,id desc nulls last limit 10
    ) recent
  `, [scope,modelId,model]);
  return row?.mean_ms && row.mean_ms > 0 ? row.mean_ms : defaultDurationMs;
}

/** 投影媒体任务的提交时间和预计耗时，兼容尚未保存估算的旧任务。 */
export function generationEstimateSql(alias: ''|'photo_task'|'voice_task' = '') {
  const field = alias ? `${alias}.` : '';
  return `case when ${field}kind in ('image','image-edit','client-photo','speech','client-voice') and ${field}created_at is not null then
    jsonb_build_object('submittedAt',${field}created_at,'estimatedDurationMs',coalesce(${field}estimated_duration_ms,${defaultDurationMs})) end`;
}
