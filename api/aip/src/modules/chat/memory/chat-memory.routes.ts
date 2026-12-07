import type { FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { clientError } from '../../../locales/client-errors.js';
import { chatMemoryDelete, findChatMemoryConversation, listChatMemories, removeChatMemory } from './chat-memory.js';

const params = z.object({ characterId: z.uuid() });
const itemParams = params.extend({ memoryId: z.uuid() });
const listQuery = z.object({ privateMode:z.enum(['true','false']).transform(value=>value==='true').optional() }).strict();

/** 注册复用客户端聊天身份校验的共同记忆查看和删除接口。 */
export function registerChatMemoryRoutes(app: FastifyInstance, pool: pg.Pool,
  rateLimit: (key:string,limit:number,seconds:number)=>Promise<boolean>) {
  // 限制同一账号的记忆写入频率。
  function allowWrite(request: FastifyRequest) { return rateLimit('chat-memory:' + request.chatUserId,30,60); }

  app.get('/:characterId/memories', async (request,reply) => {
    const id = params.safeParse(request.params);
    const query = listQuery.safeParse(request.query);
    if (!id.success || !query.success) return reply.code(400).send(clientError(request,'invalidRequest'));
    return { data: await listChatMemories(pool,request.chatUserId,id.data.characterId,query.data.privateMode) };
  });

  app.delete('/:characterId/memories/:memoryId', async (request,reply) => {
    const id = itemParams.safeParse(request.params);
    const input = chatMemoryDelete.safeParse(request.body);
    if (!id.success || !input.success) return reply.code(400).send(clientError(request,'invalidRequest'));
    if (!await allowWrite(request)) return reply.code(429).send(clientError(request,'feedbackLimited'));
    const conversation = await findChatMemoryConversation(pool,request.chatUserId,id.data.characterId);
    if (!conversation) return reply.code(404).send(clientError(request,'chatMemoryMissing'));
    if (!await removeChatMemory(pool,conversation,id.data.memoryId,input.data.version)) {
      return reply.code(409).send(clientError(request,'chatMemoryChanged'));
    }
    return { data: { id: id.data.memoryId } };
  });
}
