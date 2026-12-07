// 区分响应超过读取上限和网络中断。
export class AIResponseTooLargeError extends Error {}

// 有界读取供应商响应正文，非 JSON 内容也保留供任务详情排查。
export async function readAIResponse(response: Response, maxBytes = 1048576): Promise<unknown> {
  if (!response.body) return null;
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try {
    for (;;) {
      const part = await reader.read(); if (part.done) break;
      size += part.value.length;
      if (size > maxBytes) throw new AIResponseTooLargeError('AI_RESPONSE_TOO_LARGE');
      chunks.push(part.value);
    }
    const text = Buffer.concat(chunks).toString('utf8');
    try { return JSON.parse(text) as unknown; } catch { return text; }
  } catch (error) { await reader.cancel().catch(() => undefined); throw error; }
}

// 保存供应商请求和响应时，仅隐藏 API Key。
export function sanitizeAIResponse(value: unknown, secret: string): unknown {
  // 保持其余字段与正文原样，便于在任务详情核对真实输入输出。
  function clean(item: unknown): unknown {
    if (typeof item === 'string') return secret ? item.split(secret).join('[已隐藏]') : item;
    if (Array.isArray(item)) return item.map(clean);
    if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item).map(([key, child]) => [key, /^(?:api[_-]?key|key)$/i.test(key) ? '[已隐藏]' : clean(child)]));
    return item;
  }
  return clean(value);
}
