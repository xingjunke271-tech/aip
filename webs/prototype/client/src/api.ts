import type { AppConfig, CharacterListResponse, HealthResponse, ReadinessResponse } from '@aip/contracts';

const baseUrl = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

async function get<T>(path: string, allowUnavailable = false): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, { signal: AbortSignal.timeout(8000) });
  if (!response.ok && !(allowUnavailable && response.status === 503)) {
    throw new Error(`请求失败（${response.status}）`);
  }
  return response.json() as Promise<T>;
}

export const api = {
  // 获取资源域名及服务器毫秒时间戳。
  config: () => get<{ data: AppConfig }>('/api/v1/config'),
  characters: () => get<CharacterListResponse>('/api/v1/characters'),
  health: () => get<HealthResponse>('/api/health'),
  ready: () => get<ReadinessResponse>('/api/ready', true),
};
