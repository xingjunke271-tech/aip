import { z } from 'zod';

// 基础设施验证任务，不包含产品或用户数据。
export const probeSchema = z.object({
  version: z.literal(1),
  probeId: z.uuid(),
  delayMs: z.number().int().min(0).max(10000).default(0),
}).strict();
