import { setTimeout as delay } from 'node:timers/promises';
import { hostname } from 'node:os';
import type pg from 'pg';
import { UnrecoverableError, type Job } from 'bullmq';
import { probeSchema } from '../contracts/probe.js';

// 执行基础设施验证任务，事务锁内查重后写入结果。
export async function processProbe(job: Job, pool: pg.Pool) {
  const parsed = probeSchema.safeParse(job.data);
  if (job.name !== 'probe' || !parsed.success) throw new UnrecoverableError('Invalid probe contract');
  const { probeId, delayMs } = parsed.data;
  console.log(JSON.stringify({ event: 'job_started', jobId: job.id, probeId, instance: hostname() }));
  await delay(delayMs);
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`probe:${probeId}`]);
    const existing = await client.query('select id from worker_probe_results where id = $1', [probeId]);
    if (!existing.rowCount) await client.query('insert into worker_probe_results (id, worker_id) values ($1, $2)', [probeId, hostname()]);
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
  return { probeId };
}
