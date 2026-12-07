import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { readConfig } from '../infrastructure/config.js';
import { createInfrastructure } from '../infrastructure/connections.js';
import { createQueueConnection, createTaskQueue } from '../infrastructure/queue.js';
import { probeSchema } from '../jobs/contracts/probe.js';

const config = readConfig();
const infrastructure = createInfrastructure(config);
const connection = createQueueConnection(config.QUEUE_REDIS_URL, 'producer');
const queue = createTaskQueue(connection);
const [command = 'submit', id = randomUUID(), delayArg = '0'] = process.argv.slice(2);

try {
  await queue.waitUntilReady();
  if (command === 'submit') {
    const data = probeSchema.parse({ version: 1, probeId: id, delayMs: Number(delayArg) });
    // 队列 ID 每次不同，验证 PG 幂等而非仅验证队列去重。
    const job = await queue.add('probe', data, { jobId: randomUUID() });
    console.log(JSON.stringify({ probeId: id, jobId: job.id }));
  } else if (command === 'result') {
    const rows = await infrastructure.pool.query('select * from worker_probe_results where id = $1', [id]);
    console.log(JSON.stringify({ rows: rows.rows }));
  } else if (command === 'verify') {
    const ids = Array.from({ length: 8 }, () => randomUUID());
    const jobs = await Promise.all(ids.flatMap((probeId) => [0, 1].map(() =>
      queue.add('probe', { version: 1, probeId, delayMs: 200 }, { jobId: randomUUID() }),
    )));
    const deadline = Date.now() + 30000;
    while (true) {
      const states = await Promise.all(jobs.map((job) => job.getState()));
      if (states.every((state) => state === 'completed')) break;
      if (states.includes('failed') || Date.now() > deadline) throw new Error('Probe jobs did not complete');
      await delay(250);
    }
    const result = await infrastructure.pool.query<{ id: string; worker_id: string }>(
      'select id, worker_id from worker_probe_results where id = any($1::uuid[])', [ids],
    );
    if (result.rowCount !== ids.length) throw new Error('Idempotency verification failed');
    const workers = [...new Set(result.rows.map((row) => row.worker_id))];
    if (workers.length < 2) throw new Error('Expected at least two consuming workers');
    console.log(JSON.stringify({ submitted: jobs.length, uniqueResults: result.rowCount, workers }));
  } else {
    throw new Error('Use submit, result or verify');
  }
} finally {
  await queue.close();
  connection.disconnect();
  await infrastructure.close();
}
