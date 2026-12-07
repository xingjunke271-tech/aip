import { adminRequest } from './admin-api';
import mediaTaskTimeoutMinutes from '@aip/contracts/media-task-timeouts.json';
import type { MediaGenerationEstimate } from '@aip/contracts';

export type AIResult = { audios?:{id:string;path:string;durationMs:number}[]; videos?: {id:string;path:string;width:number;height:number;durationMs:number}[]; images?: { id: string; path: string; width: number; height: number }[]; text: string; model: string; elapsedMs: number; usage: { inputTokens: number; outputTokens: number; totalTokens: number } | null; attempts: { model: string; status: string; code?: string; elapsedMs: number }[] };

// 提交真实后台 AI 任务并通过事件接收完成状态，取消只停止当前页面等待。
export async function generateAITask(task: Record<string, unknown>, signal?: AbortSignal, onGeneration?: (estimate: MediaGenerationEstimate) => void): Promise<AIResult> {
  if (signal?.aborted) throw new DOMException('已停止等待', 'AbortError');
  const { data } = await adminRequest<{ data: { id: string } }>('/ai/tasks', { ...task, id: task.id ?? crypto.randomUUID() });
  const kind=String(task.kind);
  const waitMinutes=Object.hasOwn(mediaTaskTimeoutMinutes,kind)
    ? mediaTaskTimeoutMinutes[kind as keyof typeof mediaTaskTimeoutMinutes] : 2;
  window.dispatchEvent(new Event('ai-task-updated'));
  return new Promise((resolve, reject) => {
    const events = new EventSource(`/api/admin/v1/ai/tasks/${data.id}/events`, { withCredentials: true });
    // 清理事件连接、超时和取消监听。
    const close = () => { events.close(); clearTimeout(timeout); signal?.removeEventListener('abort', abort); };
    // 页面取消后不再应用迟到结果。
    const abort = () => { close(); reject(new DOMException('已停止等待', 'AbortError')); };
    const timeout = setTimeout(() => { close(); reject(new Error('等待任务超时，可在任务列表查看结果')); }, waitMinutes*60_000+5_000);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    events.addEventListener('task', event => {
      const state = JSON.parse((event as MessageEvent).data);
      const estimate = state.speechGeneration ?? state.imageGeneration;
      if (estimate && (state.status === 'queued' || state.status === 'running')) onGeneration?.(estimate);
      if (state.status === 'completed') { close(); window.dispatchEvent(new Event('ai-task-updated')); resolve(state.result as AIResult); }
      else if (state.status === 'failed'||state.status==='cancelled') { close(); window.dispatchEvent(new Event('ai-task-updated')); reject(new Error(`${state.error_message ?? 'AI 任务失败'}${state.error_code ? `（${state.error_code}）` : ''}`)); }
    });
    events.onerror = () => { close(); reject(new Error('任务通知连接中断，可在任务列表查看结果')); };
  });
}
