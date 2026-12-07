import websocket from '@fastify/websocket';
import { registerClientChat } from './modules/chat/conversation/client-chat.routes.js';
import { registerChatPhotoRoutes } from './modules/chat/photos/chat-photo.routes.js';
import { registerClientSocket } from './modules/chat/realtime/chat-socket.js';
import { registerClientAssets } from './modules/chat/assets/client-assets.routes.js';
import { registerClientCommerce } from './modules/commerce/client-commerce.routes.js';
import { registerClientMarket } from './modules/market/market.routes.js';
import { registerClientRankings } from './modules/rankings/client-rankings.routes.js';
import type { NotifyClientAccount } from './modules/commerce/account-overview.js';
import type { NotifyClientFeedback } from './modules/feedback/feedback-notifications.js';
import { clientError } from './locales/client-errors.js';
import Fastify from 'fastify';
import { registerFRWINotifications } from './modules/ai/media/frwi-notifications.js';
import { createStorageRegistry, readResourceDomain } from './modules/file/storage.js';
import cors from '@fastify/cors';
import { hostname } from 'node:os';
import type { CharacterListResponse, HealthResponse, ReadinessResponse } from '@aip/contracts';
import type pg from 'pg';
import { registerAdminRoutes } from './modules/administration/admin.routes.js';
import { registerDiscovery } from './modules/character/discovery.routes.js';
import { registerClientAuth } from './modules/user-management/client-auth.routes.js';
import { registerClientProfile } from './modules/user-management/client-profile.routes.js';
import { registerClientFeedback } from './modules/feedback/client-feedback.routes.js';

interface Options {
  rankingCache?:import('./modules/rankings/ranking-cache.js').RankingCache;
  notifyClientAccount?: NotifyClientAccount;
  notifyClientFeedback?: NotifyClientFeedback;
  clientChatQueueUrl?: string;
  clientChatOnline?: () => Promise<boolean>;
  notifyChatOpening?: () => void;
  clientAuthRateLimit?: (key: string, limit: number, seconds: number) => Promise<boolean>;
  clientJwtKey?: Uint8Array;
  pool?: pg.Pool;
  webOrigin?: string | undefined;
  check: () => Promise<ReadinessResponse['checks']>;
  logger?: boolean;
  resourceDomain?: string;
  checkQueue?: () => Promise<boolean>;
  trustedProxies?: string[];
}

// 组装无状态 HTTP 服务及健康检查接口。
export function buildApp(options: Options) {
  const resourceDomain = options.resourceDomain ?? readResourceDomain();
  const app = Fastify({ logger: options.logger ?? false, trustProxy: options.trustedProxies?.length ? options.trustedProxies : false });
  if (options.clientChatQueueUrl) app.register(websocket, { options: { maxPayload: 65536, perMessageDeflate: false } });
  const pool = options.pool;
  if (pool) {
    const storage = createStorageRegistry();
    registerAdminRoutes(app, pool, storage, options.notifyClientFeedback, options.notifyClientAccount);
    registerFRWINotifications(app, pool);
    const rateLimit = options.clientAuthRateLimit;
    app.register(async client => {
      client.setErrorHandler((error, request, reply) => {
        const code = error && typeof error === 'object' && 'statusCode' in error ? error.statusCode : undefined;
        const status = typeof code === 'number' && code >= 400 && code < 500 ? code : 503;
        if (status === 503) request.log.error({ event: 'client_request_failed', requestId: request.id });
        return reply.header('Cache-Control', 'no-store').code(status).send({ ...clientError(request, status === 503 ? 'unavailable' : 'invalidRequest'), requestId: request.id });
      });
      registerDiscovery(client, pool, storage, resourceDomain, rateLimit);
      if (rateLimit) {
        if (!options.clientJwtKey) throw new Error('缺少客户端 JWT 签名密钥');
        client.decorate('clientJwtKey',options.clientJwtKey);
        const queueUrl = options.clientChatQueueUrl;
        const notifyChatOpening = queueUrl ? options.notifyChatOpening ?? (() => undefined) : undefined;
        client.register(async auth => registerClientAuth(auth,pool,rateLimit,notifyChatOpening,options.notifyClientAccount), { prefix: '/api/v1/auth' });
        client.register(async profile => registerClientProfile(profile, pool, storage, rateLimit,notifyChatOpening), { prefix: '/api/v1/account/profile' });
        client.register(async assets => registerClientAssets(assets,pool,rateLimit,queueUrl,options.notifyClientAccount),{prefix:'/api/v1/assets'});
        client.register(async commerce => registerClientCommerce(commerce,pool,rateLimit,options.notifyClientAccount),{prefix:'/api/v1/commerce'});
        client.register(async market => registerClientMarket(market,pool,storage,resourceDomain,rateLimit,queueUrl,options.notifyClientAccount),{prefix:'/api/v1/market'});
        client.register(async rankings=>registerClientRankings(rankings,pool,storage,resourceDomain,options.rankingCache),{prefix:'/api/v1/rankings'});
        if (queueUrl) {
          registerClientSocket(client,pool,queueUrl,resourceDomain,options.clientChatOnline,notifyChatOpening);
          client.register(async chat => registerClientChat(chat, pool, rateLimit, queueUrl,storage,resourceDomain,options.clientChatOnline,notifyChatOpening), { prefix: '/api/v1/chat' });
          client.register(async photos=>registerChatPhotoRoutes(photos,pool,storage,queueUrl,rateLimit,options.notifyClientAccount),{prefix:'/api/v1'});
        }
        client.register(async feedback => registerClientFeedback(feedback, pool, rateLimit), { prefix: '/api/v1/feedback' });
      }
    });
  }
  if (options.webOrigin) app.register(cors, { origin: options.webOrigin });
  app.addHook('onRequest', async (_request, reply) => { reply.header('X-Instance-Id', hostname()); });

  app.get('/api/v1/config', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return { data: { resourceDomain, serverTimestamp: Date.now() } };
  });
  app.get('/api/health', async (): Promise<HealthResponse> => ({ status: 'ok', service: 'aip-api' }));
  app.get('/api/ready', async (_request, reply): Promise<ReadinessResponse> => {
    const checks = await options.check();
    const queue = options.checkQueue ? await options.checkQueue() : undefined;
    const ready = checks.postgres && checks.redis && queue !== false;
    reply.code(ready ? 200 : 503);
    return { status: ready ? 'ok' : 'degraded', checks: { ...checks, ...(queue === undefined ? {} : { queue }) } };
  });
  app.get('/api/v1/characters', async (): Promise<CharacterListResponse> => ({
    source: 'demo',
    items: [{
      id: 'demo-lin',
      name: '林间',
      description: '喜欢散步、旧唱片，以及听你讲今天的小事。',
      greeting: '今天有什么想分享的吗？我在听。',
      tags: ['温柔', '耐心', '慢慢熟悉'],
    }],
  }));
  return app;
}
