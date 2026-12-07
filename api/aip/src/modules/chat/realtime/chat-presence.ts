import type { Redis } from 'ioredis';

const workerKey = 'aip:chat:online-workers';
const leaseMs = 16000;
export const CHAT_PRESENCE_CHANNEL = 'aip:chat:presence';
export const CHAT_PENDING_CHANNEL = 'aip:chat:pending-message';
export const chatPresenceIntervalMs = 5000;

/** 判断共享聊天能力组中是否还有未过期的可用 Worker。 */
export async function readChatOnline(redis: Pick<Redis,'zcount'>) {
  return redis.zcount(workerKey, '(' + Date.now(), '+inf').then(count => count > 0, () => false);
}

/** 维护本实例的在线心跳，在聚合状态改变时通知 WebSocket 服务。 */
export async function publishChatWorkerPresence(redis: Pick<Redis,'eval'>, instance: string, online: boolean) {
  await redis.eval(`
    local now = tonumber(ARGV[1])
    redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)
    local before = redis.call('ZCARD', KEYS[1]) > 0
    if ARGV[4] == '1' then
      redis.call('ZADD', KEYS[1], now + tonumber(ARGV[2]), ARGV[3])
      redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[2]))
    else
      redis.call('ZREM', KEYS[1], ARGV[3])
    end
    local after = redis.call('ZCARD', KEYS[1]) > 0
    if before ~= after then redis.call('PUBLISH', ARGV[5], after and 'online' or 'offline') end
  `,1,workerKey,Date.now(),leaseMs,instance,online?'1':'0',CHAT_PRESENCE_CHANNEL);
}
