import { Queue } from 'bullmq';
import { Redis } from 'ioredis';

export const QUEUE_NAME = 'foundation-v1';
export const QUEUE_PREFIX = 'aip:jobs';

// 创建快速失败的队列生产连接或支持持续重连的消费连接。
export function createQueueConnection(url: string, role: 'producer' | 'worker', lazyConnect = false) {
  const connection = new Redis(url, {
    lazyConnect,
    maxRetriesPerRequest: role === 'worker' ? null : 1,
    enableOfflineQueue: role === 'worker',
    connectTimeout: 2000,
    ...(role === 'producer' ? { commandTimeout: 3000 } : {}),
  });
  connection.on('error', () => console.error(JSON.stringify({ event: 'queue_connection_error', role })));
  return connection;
}

// 创建基础验证任务队列，统一任务重试与保留策略。
export function createTaskQueue(connection: Redis) {
  return new Queue(QUEUE_NAME, {
    connection,
    prefix: QUEUE_PREFIX,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
      removeOnComplete: { age: 86400, count: 1000 },
      removeOnFail: { age: 604800, count: 1000 },
    },
  });
}
