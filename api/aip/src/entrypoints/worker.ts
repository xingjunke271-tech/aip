import Fastify from 'fastify';
import { Worker } from 'bullmq';
import { readConfig } from '../infrastructure/config.js';
import { createInfrastructure } from '../infrastructure/connections.js';
import { createQueueConnection, QUEUE_NAME, QUEUE_PREFIX } from '../infrastructure/queue.js';
import { registerShutdown } from '../infrastructure/shutdown.js';
import { processProbe } from '../jobs/processors/probe.js';

const config = readConfig();
const infrastructure = createInfrastructure(config);
const connection = createQueueConnection(config.QUEUE_REDIS_URL, 'worker');
const probeConnection = createQueueConnection(config.QUEUE_REDIS_URL, 'producer');
const worker = new Worker(QUEUE_NAME, (job) => processProbe(job, infrastructure.pool), {
  connection,
  prefix: QUEUE_PREFIX,
  concurrency: config.WORKER_CONCURRENCY,
  lockDuration: 15000,
  stalledInterval: 5000,
  maxStalledCount: 2,
});
const health = Fastify({ logger: true });
let closing = false;
worker.on('error', () => health.log.error({ event: 'worker_error' }));
worker.on('failed', (job) => health.log.warn({ event: 'job_failed', jobId: job?.id, attemptsMade: job?.attemptsMade }));
worker.on('completed', (job) => health.log.info({ event: 'job_completed', jobId: job.id }));
worker.on('stalled', (jobId) => health.log.warn({ event: 'job_stalled', jobId }));
health.get('/health', async (_request, reply) => {
  const checks = await infrastructure.check();
  const queue = await probeConnection.ping().then(() => true, () => false);
  const ready = !closing && worker.isRunning() && checks.postgres && queue;
  reply.code(ready ? 200 : 503);
  return { status: ready ? 'ok' : 'degraded', checks: { postgres: checks.postgres, queue, consuming: worker.isRunning() } };
});

// 停止领取任务，等待在途任务完成并释放连接。
async function close() {
  closing = true;
  await worker.close();
  await health.close();
  connection.disconnect();
  probeConnection.disconnect();
  await infrastructure.close();
}
registerShutdown(close, config.SHUTDOWN_TIMEOUT_MS);
try {
  await health.listen({ host: config.HOST, port: config.WORKER_HEALTH_PORT });
} catch (error) {
  health.log.error(error);
  await close();
  process.exitCode = 1;
}
