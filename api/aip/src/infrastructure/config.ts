import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3003),
  WEB_ORIGIN: z.preprocess(value => value === '' ? undefined : value, z.url().optional()),
  TRUSTED_PROXY_CIDRS: z.string().default('').transform(value => value.split(',').map(item => item.trim()).filter(Boolean)),
  CLIENT_JWT_SECRET: z.string().optional(),
  DATABASE_URL: z.url().default('postgresql://aip:aip_local_only@127.0.0.1:5432/aip'),
  REDIS_URL: z.url().default('redis://:aip_local_only@127.0.0.1:6379'),
  QUEUE_REDIS_URL: z.url().default('redis://:aip_local_only@127.0.0.1:6380'),
  PG_POOL_MAX: z.coerce.number().int().min(1).max(50).default(5),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(2),
  WORKER_HEALTH_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
});

// 读取并校验服务运行配置。
export function readConfig() {
  return schema.parse(process.env);
}
