import type { Attempt, RoutedResult } from '../../ai/text/ai-service.js';

/** 构建聊天模型执行指标，保留供应商适配器提供的请求和响应快照。 */
export function chatTaskMetrics(attempts: Attempt[], result?: RoutedResult) {
  return {
    model: result?.model ?? attempts.at(-1)?.model,
    usage: result?.usage,
    attempts: attempts.map(({ provider, model, status, code, elapsedMs, usage, upstreamRequest, upstreamResponse }) => ({
      provider, model, status, code, elapsedMs, usage, upstreamRequest, upstreamResponse,
    })),
  };
}
