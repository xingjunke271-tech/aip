import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { createClient } from 'redis';
import type { readConfig } from './config.js';
import * as schema from '../db/schema.js';

// 创建数据库和缓存连接并提供健康检查与关闭能力。
export function createInfrastructure(config: ReturnType<typeof readConfig>) {
  const pool = new pg.Pool({
    connectionString: config.DATABASE_URL,
    connectionTimeoutMillis: 2000,
    query_timeout: 2000,
    max: config.PG_POOL_MAX,
  });
  pool.on('error', () => console.error('PostgreSQL connection unavailable'));
  const db = drizzle(pool, { schema });
  const redis = createClient({
    url: config.REDIS_URL,
    disableOfflineQueue: true,
    socket: { connectTimeout: 2000, reconnectStrategy: false },
  });
  redis.on('error', () => console.error('Redis connection unavailable'));

  // 串行化 Redis 首次连接，允许基础服务恢复后再次检查。
  let connecting: Promise<unknown> | undefined;
  async function connectRedis() {
    if (!redis.isOpen) {
      connecting ??= redis.connect().finally(() => { connecting = undefined; });
      await connecting;
    }
  }

  return {
    db,
    pool,
    redis,
    rankingCache:{
      /** 读取跨副本共享的角色榜快照。 */
      async get(key:string){await connectRedis();return redis.withCommandOptions({timeout:1000}).get(key);},
      /** 分数和名次缓存 30 秒，角色资料在返回前重新读取。 */
      async put(key:string,value:string){await connectRedis();await redis.withCommandOptions({timeout:1000}).set(key,value,{EX:30});},
    },
    // 使用 Redis 原子计数限制客户端登录和注册频率。
    async allowClientAuth(key: string, limit: number, seconds: number) {
      await connectRedis();
      const count = await redis.withCommandOptions({ timeout: 2000 }).eval(
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]); end; return n",
        { keys: ['aip:rate-limit:client-auth:' + key], arguments: [String(seconds)] },
      );
      return Number(count) <= limit;
    },
    // 检查数据库和缓存是否可用。
    async check() {
      const results = await Promise.allSettled([
        pool.query('select 1'),
        connectRedis().then(() => redis.withCommandOptions({ timeout: 2000 }).ping()),
      ]);
      return {
        postgres: results[0].status === 'fulfilled',
        redis: results[1].status === 'fulfilled',
      };
    },
    // 关闭缓存和数据库连接。
    async close() {
      if (connecting) await connecting.catch(() => undefined);
      if (redis.isOpen) redis.destroy();
      await pool.end();
    },
  };
}
