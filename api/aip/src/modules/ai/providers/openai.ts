import { AIResponseTooLargeError, readAIResponse, sanitizeAIResponse } from './ai-response.js';
import { z } from 'zod';

const configSchema = z.object({
  OPENAI_API_KEY: z.preprocess(value => value === '' ? undefined : value, z.string().trim().min(1).optional()),
  OPENAI_MODEL: z.string().trim().regex(/^[a-zA-Z0-9._:-]{1,100}$/).default('gpt-4.1-mini'),
  OPENAI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(45000),
});
export const textInputSchema = z.object({
  instructions: z.string().max(16000),
  jsonOutput: z.boolean().optional(),
  // 为完整角色译文、聊天历史以及 XML 和 JSON 转义后的长度预留空间。
  input: z.union([z.string().min(1).max(512000).refine(value=>!!value.trim()),z.array(z.object({role:z.enum(['user','assistant']),content:z.string().min(1).max(32000).refine(value=>!!value.trim())}).strict()).min(1).max(21).refine(messages=>messages.reduce((sum,item)=>sum+item.content.length,0)<=48000)]),
  maxOutputTokens: z.number().int().min(16).max(32000).default(1024),
}).strict();
const responseSchema = z.object({
  id: z.string(), model: z.string(), status: z.string(),
  output: z.array(z.object({
    type: z.string(),
    role: z.string().optional(),
    content: z.array(z.object({ type: z.string(), text: z.string().optional(), refusal:z.string().optional() })).optional(),
  })),
  usage: z.object({ input_tokens: z.number().int().nonnegative(), output_tokens: z.number().int().nonnegative(), total_tokens: z.number().int().nonnegative() }).nullable().optional(),
});

export type OpenAITextInput = z.input<typeof textInputSchema>;
export type OpenAITextResult = { id: string; model: string; text: string; elapsedMs: number; usage: { inputTokens: number; outputTokens: number; totalTokens: number } | null; upstreamResponse?: unknown; upstreamRequest?: unknown };

export class OpenAIError extends Error {
  upstreamResponse?: unknown;
  upstreamRequest?: unknown;
  // 创建安全的供应商错误，可保留已确认用量，不携带密钥；脱敏响应仅随任务保存，不进入公共错误消息。
  constructor(public readonly code: string, public readonly statusCode: number, message: string, public readonly usage?: OpenAITextResult['usage']) { super(message); this.name = 'OpenAIError'; }
}

// 创建服务端 OpenAI 适配器，关闭供应商存储和自动重试，返回脱敏诊断响应。
export function createOpenAIClient(environment: NodeJS.ProcessEnv = process.env, transport: typeof fetch = fetch) {
  const config = configSchema.safeParse(environment);
  if (!config.success) throw new OpenAIError('AI_CONFIG_INVALID', 503, 'OpenAI 配置无效');
  const { OPENAI_API_KEY: apiKey, OPENAI_MODEL: model, OPENAI_TIMEOUT_MS: timeoutMs } = config.data;
  return {
    // 返回可公开的连接状态，不暴露服务端密钥。
    status() { return { provider: 'openai', configured: !!apiKey, model }; },
    // 调用 Responses API 完整生成文本，并返回用量和耗时。
    async generateText(input: OpenAITextInput, signal?: AbortSignal): Promise<OpenAITextResult> {
      const parsed = textInputSchema.safeParse(input);
      if (!parsed.success) throw new OpenAIError('AI_INPUT_INVALID', 400, 'AI 请求内容无效或过长');
      if (!apiKey) throw new OpenAIError('AI_NOT_CONFIGURED', 503, '尚未配置 OpenAI 密钥');
      const timeout = AbortSignal.timeout(timeoutMs);
      const combined = signal ? AbortSignal.any([timeout, signal]) : timeout;
      const start = performance.now();
      const requestBody = { model, ...(parsed.data.instructions?{instructions:parsed.data.instructions}:{}), input: parsed.data.input, max_output_tokens: parsed.data.maxOutputTokens, ...(parsed.data.jsonOutput ? { text: { format: { type: 'json_object' } } } : {}), store: false, stream: false };
      const upstreamRequest = sanitizeAIResponse(requestBody, apiKey);
      let upstreamResponse: unknown;
      try {
        const response = await transport('https://api.openai.com/v1/responses', {
          method: 'POST', redirect: 'error', signal: combined,
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody),
        });
        const raw = await readAIResponse(response);
        upstreamResponse = sanitizeAIResponse(raw, apiKey);
        if (!response.ok) {
          if (response.status === 429) {
            const failure = z.object({ error: z.object({ code: z.string().nullable().optional(), type: z.string().optional() }) }).safeParse(raw);
            if (failure.success && [failure.data.error.code, failure.data.error.type].some(code => ['insufficient_quota', 'billing_hard_limit_reached', 'billing_not_active'].includes(code ?? ''))) throw new OpenAIError('AI_QUOTA_EXHAUSTED', 503, 'OpenAI API 余额不足或达到用量上限');
            throw new OpenAIError('AI_RATE_LIMITED', 503, 'OpenAI 请求受限，请稍后再试');
          }
          if (response.status === 401) throw new OpenAIError('AI_AUTH_FAILED', 503, 'OpenAI 密钥无效');
          if (response.status === 403) throw new OpenAIError('AI_MODEL_FORBIDDEN',503,'当前 Key 无此模型的调用权限');
          if (response.status === 404) throw new OpenAIError('AI_MODEL_NOT_FOUND',503,'模型不可用或不存在');
          if (response.status === 400 || response.status === 422) throw new OpenAIError('AI_INPUT_REJECTED',400,'模型拒绝了请求参数或内容，请检查输入');
          throw new OpenAIError('AI_UPSTREAM_FAILED', 502, 'OpenAI 请求失败');
        }
        const data = responseSchema.safeParse(raw);
        if (!data.success) throw new OpenAIError('AI_RESPONSE_INCOMPLETE', 502, 'OpenAI 返回格式不完整');
        const rawUsage = data.data.usage;
        const usage = rawUsage ? { inputTokens: rawUsage.input_tokens, outputTokens: rawUsage.output_tokens, totalTokens: rawUsage.total_tokens } : null;
        const parts = data.data.output.filter(item => item.type === 'message' && item.role === 'assistant').flatMap(item => item.content ?? []);
        const text = parts.map(item => item.type==='output_text' ? item.text : item.type==='refusal' ? item.refusal : '').join('').replaceAll('\0','');
        if (!text.trim() && parts.some(item=>item.type==='refusal')) throw new OpenAIError('AI_CONTENT_REFUSED',400,'当前请求无法回复，请调整内容',usage);
        if (!text.trim() && data.data.status !== 'completed') throw new OpenAIError('AI_RESPONSE_INCOMPLETE', 502, 'OpenAI 未完成回复', usage);
        if (!text.trim()) throw new OpenAIError('AI_EMPTY_RESPONSE', 502, 'OpenAI 未返回可用文本',usage);
        return { id: data.data.id, model: data.data.model, text, elapsedMs: Math.round(performance.now() - start), usage, upstreamResponse, upstreamRequest };
      } catch (error) {
        if (error instanceof OpenAIError) { error.upstreamResponse = upstreamResponse; error.upstreamRequest = upstreamRequest; throw error; }
        if (signal?.aborted) throw Object.assign(new OpenAIError('AI_CANCELLED', 499, 'AI 请求已取消'), { upstreamRequest });
        if (timeout.aborted) throw Object.assign(new OpenAIError('AI_TIMEOUT', 504, 'OpenAI 请求超时'), { upstreamRequest });
        if (error instanceof AIResponseTooLargeError) throw Object.assign(new OpenAIError('AI_RESPONSE_INCOMPLETE',502,'OpenAI 响应超出大小限制'),{upstreamRequest});
        throw Object.assign(new OpenAIError('AI_CONNECTION_FAILED', 502, '无法连接 OpenAI'), { upstreamRequest });
      }
    },
  };
}
