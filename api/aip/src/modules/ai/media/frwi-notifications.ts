import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { createQueueConnection } from '../../../infrastructure/queue.js';
import { FRWI_WAKE_CHANNEL } from './image-tasks.js';

// 接收供应商回调提示，仅唤醒带 Key 的权威查询，不相信回调中的状态和图片地址。
export function registerFRWINotifications(app: FastifyInstance, pool: pg.Pool, makeConnection = () => createQueueConnection(process.env.QUEUE_REDIS_URL ?? 'redis://:aip_local_only@127.0.0.1:6380','producer')) {
  let redis: ReturnType<typeof makeConnection> | undefined;
  app.addHook('onClose',async()=>redis?.disconnect());
  app.post('/api/v1/ai/frwi/notifications',{bodyLimit:262144},async(request,reply)=>{
    const parsed=z.object({task_id:z.uuid()}).safeParse(request.body);
    if(!parsed.success)return reply.code(400).send({error:{code:'AI_INPUT_INVALID',message:'回调任务编号无效'}});
    const id=parsed.data.task_id;
    const task=(await pool.query("select id from ai_tasks where id=$1 and kind in ('image','image-edit','video','client-photo') and status='running' and deadline_at>now()",[id])).rows;
    if(task.length===1){
      redis??=makeConnection();
      try { if(await redis.set(`aip:ai:frwi-notify:${id}`,'1','EX',10,'NX'))await redis.publish(FRWI_WAKE_CHANNEL,id); }
      catch { return reply.code(503).send({error:{code:'AI_QUEUE_UNAVAILABLE',message:'通知暂不可用'}}); }
    }
    return {data:{accepted:true}};
  });
}
