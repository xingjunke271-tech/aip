import { AIResponseTooLargeError, readAIResponse, sanitizeAIResponse } from './ai-response.js';
import { z } from 'zod';
import { OpenAIError, textInputSchema, type OpenAITextInput, type OpenAITextResult } from './openai.js';
import { supportsTextModel } from './text-providers.js';

const responseSchema = z.object({
  id: z.string(), model: z.string(),
  choices: z.array(z.object({ finish_reason: z.string(), message: z.object({ content: z.string().nullable(), refusal: z.string().nullable().optional() }) })).min(1),
  usage: z.object({ prompt_tokens: z.number().int().nonnegative(), completion_tokens: z.number().int().nonnegative(), total_tokens: z.number().int().nonnegative() }).optional(),
});

// 创建使用官方地址的 DeepSeek 文本适配器，默认关闭思考模式，不自动重试。
export function createDeepSeekClient(apiKey: string, model: string, transport: typeof fetch = fetch) {
  if (!supportsTextModel('deepseek', model)) throw new OpenAIError('AI_CONFIG_INVALID', 503, 'DeepSeek 模型配置无效');
  return {
    // 返回安全的供应商及模型状态，不返回密钥。
    status() { return { provider: 'deepseek', configured: !!apiKey, model }; },
    // 原样发送字符串或消息列表，返回正文、用量及脱敏接口快照。
    async generateText(input: OpenAITextInput, signal?: AbortSignal): Promise<OpenAITextResult> {
      const parsed = textInputSchema.safeParse(input);
      if (!parsed.success) throw new OpenAIError('AI_INPUT_INVALID', 400, 'AI 请求内容无效或过长');
      if (!apiKey) throw new OpenAIError('AI_NOT_CONFIGURED', 503, '尚未配置 DeepSeek 密钥');
      const timeout = AbortSignal.timeout(45000);
      const combined = signal ? AbortSignal.any([timeout, signal]) : timeout;
      const started = performance.now();
      const requestBody = { model, messages: [...(parsed.data.instructions?[{role:'system' as const,content:parsed.data.instructions}]:[]),...(typeof parsed.data.input==='string'?[{role:'user' as const,content:parsed.data.input}]:parsed.data.input)], max_tokens: parsed.data.maxOutputTokens, ...(parsed.data.jsonOutput ? { response_format: { type: 'json_object' } } : {}), thinking: { type: 'disabled' }, stream: false };
      const upstreamRequest = sanitizeAIResponse(requestBody, apiKey);
      let upstreamResponse: unknown;
      try {
        const response = await transport('https://api.deepseek.com/chat/completions', {
          method: 'POST', redirect: 'error', signal: combined,
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody),
        });
        const raw = await readAIResponse(response);
        upstreamResponse = sanitizeAIResponse(raw, apiKey);
        if (!response.ok) {
          if (response.status === 401) throw new OpenAIError('AI_AUTH_FAILED', 503, 'DeepSeek 密钥无效');
          if (response.status === 402) throw new OpenAIError('AI_QUOTA_EXHAUSTED', 503, 'DeepSeek API 余额不足');
          if (response.status === 403) throw new OpenAIError('AI_MODEL_FORBIDDEN', 503, '当前 Key 无此 DeepSeek 模型的调用权限');
          if (response.status === 404) throw new OpenAIError('AI_MODEL_NOT_FOUND', 503, 'DeepSeek 模型不可用或不存在');
          if (response.status === 429) throw new OpenAIError('AI_RATE_LIMITED', 503, 'DeepSeek 请求受限，请稍后再试');
          if (response.status === 408 || response.status === 504) throw new OpenAIError('AI_TIMEOUT', 504, 'DeepSeek 请求超时');
          if (response.status === 400 || response.status === 422) throw new OpenAIError('AI_INPUT_REJECTED', 400, 'DeepSeek 拒绝了请求参数或内容，请检查输入');
          throw new OpenAIError('AI_UPSTREAM_FAILED', 502, 'DeepSeek 请求失败');
        }
        const parsedResponse = responseSchema.safeParse(raw);
        if (!parsedResponse.success) throw new OpenAIError('AI_RESPONSE_INCOMPLETE', 502, 'DeepSeek 返回格式不完整');
        const data = parsedResponse.data;
        const usage = data.usage ? { inputTokens: data.usage.prompt_tokens, outputTokens: data.usage.completion_tokens, totalTokens: data.usage.total_tokens } : null;
        const choice = data.choices[0]!;
        const text = (choice.message.refusal?.trim() || choice.message.content || '').replaceAll('\0','');
        if (!text.trim() && choice.finish_reason === 'content_filter') throw new OpenAIError('AI_CONTENT_REFUSED', 400, '当前请求无法回复，请调整内容', usage);
        if (!text.trim() && choice.finish_reason !== 'stop') throw new OpenAIError('AI_RESPONSE_INCOMPLETE', 502, 'DeepSeek 未完成回复', usage);
        if (!text?.trim()) throw new OpenAIError('AI_EMPTY_RESPONSE', 502, 'DeepSeek 未返回可用文本', usage);
        return { id: data.id, model: data.model, text, elapsedMs: Math.round(performance.now() - started), usage, upstreamResponse, upstreamRequest };
      } catch (error) {
        if (error instanceof OpenAIError) { error.upstreamResponse = upstreamResponse; error.upstreamRequest = upstreamRequest; throw error; }
        if (signal?.aborted) throw Object.assign(new OpenAIError('AI_CANCELLED', 499, 'AI 请求已取消'), { upstreamRequest });
        if (timeout.aborted) throw Object.assign(new OpenAIError('AI_TIMEOUT', 504, 'DeepSeek 请求超时'), { upstreamRequest });
        if (error instanceof AIResponseTooLargeError) throw Object.assign(new OpenAIError('AI_RESPONSE_INCOMPLETE',502,'DeepSeek 响应超出大小限制'),{upstreamRequest});
        throw Object.assign(new OpenAIError('AI_CONNECTION_FAILED', 502, '无法连接 DeepSeek'), { upstreamRequest });
      }
    },
  };
}
