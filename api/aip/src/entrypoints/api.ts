import { buildApp } from '../app.js';
import { readConfig } from '../infrastructure/config.js';
import { createInfrastructure } from '../infrastructure/connections.js';
import { createQueueConnection } from '../infrastructure/queue.js';
import { registerShutdown } from '../infrastructure/shutdown.js';
import { readChatOnline } from '../modules/chat/realtime/chat-presence.js';
import { CLIENT_ACCOUNT_CHANNEL } from '../modules/commerce/account-overview.js';
import { CLIENT_FEEDBACK_CHANNEL } from '../modules/feedback/feedback-notifications.js';
import { readClientJwtKey } from '../modules/user-management/client-jwt.js';
import { createAIQueue } from '../modules/ai/text/ai-tasks.js';
import { notifyAITasks } from '../modules/ai/tasks/task-notifications.js';

const config = readConfig();
const clientJwtKey = readClientJwtKey(config.CLIENT_JWT_SECRET);
const infrastructure = createInfrastructure(config);
const queueConnection = createQueueConnection(config.QUEUE_REDIS_URL, 'producer');
const openingQueue = createAIQueue(queueConnection);
const app = buildApp({
  pool: infrastructure.pool,
  rankingCache: infrastructure.rankingCache,
  clientJwtKey,
  clientChatQueueUrl: config.QUEUE_REDIS_URL,
  // 开场事务提交后唤醒聊天调度，数据库保留到期记录。
  notifyChatOpening: () => {
    void notifyAITasks(openingQueue,'chat').catch(()=>{
      console.error(JSON.stringify({event:'chat_opening_wake_failed'}));
    });
  },
  // 提交语言、资产或会员变更后通知所有 API 副本刷新该账号。
  notifyClientAccount: userId => {
    void queueConnection.publish(CLIENT_ACCOUNT_CHANNEL,userId).catch(()=>{
      console.error(JSON.stringify({event:'account_notification_failed'}));
    });
  },
  // 反馈状态或回复提交后，只广播反馈归属及可选的回复 ID。
  notifyClientFeedback: (userId,feedbackId,replyId) => {
    const ids=replyId?[userId,feedbackId,replyId]:[userId,feedbackId];
    void queueConnection.publish(CLIENT_FEEDBACK_CHANNEL,ids.join(':')).catch(()=>{
      console.error(JSON.stringify({event:'feedback_notification_failed'}));
    });
  },
  // 从共享状态读取聊天能力，队列连接异常时显示离线。
  clientChatOnline: () => readChatOnline(queueConnection),
  clientAuthRateLimit: infrastructure.allowClientAuth,
  webOrigin: config.WEB_ORIGIN,
  trustedProxies: config.TRUSTED_PROXY_CIDRS,
  check: infrastructure.check,
  // 检查任务队列连接是否可用。
  checkQueue: async () => queueConnection.ping().then(() => true, () => false),
  logger: true,
});
app.addHook('onClose', async () => {
  await openingQueue.close();
  queueConnection.disconnect();
  await infrastructure.close();
});
registerShutdown(() => app.close(), config.SHUTDOWN_TIMEOUT_MS);

try {
  await app.listen({ host: config.HOST, port: config.PORT });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}
