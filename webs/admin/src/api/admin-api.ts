import { hasAdminTicket, clearAdminTicket } from '../state/session';
import type { UploadedFile, AppConfig } from '@aip/contracts';
import { readMediaMetadata, captureVideoPoster } from '../utils/media-metadata';

// 仅认证失败响应清除会话，网络错误、权限不足和服务异常保留登录提示。
function handleAuthenticationStatus(response:Response){
  if(response.status===401){clearAdminTicket();window.dispatchEvent(new Event('admin-session-expired'));}
}

// 请求后台独立接口，统一处理会话过期和业务错误。
export async function adminRequest<T>(path: string, body?: unknown): Promise<T> {
  if (path === '/auth/me' && !hasAdminTicket()) {
    window.dispatchEvent(new Event('admin-session-expired'));
    throw new Error('请先登录管理后台');
  }
  const response = await fetch(`/api/admin/v1${path}`, { method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }).catch(()=>{throw new Error('后台暂时无法连接，请稍后重试');});
  handleAuthenticationStatus(response);
  const result = await response.json().catch(()=>{throw new Error('后台暂时无法连接，请稍后重试');});
  if (response.status === 401) { clearAdminTicket(); window.dispatchEvent(new Event('admin-session-expired')); }
  if (!response.ok) throw new Error(result.error?.message ?? '请求失败，请稍后重试');
  return result as T;
}

// 上传前读取媒体信息，与文件一并提交，由浏览器设置 multipart 边界。
export async function uploadAdminFile(file: File, options:{draft?:boolean}={}): Promise<UploadedFile & { url: string; posterUrl?:string }> {
  const [metadata, config, poster] = await Promise.all([readMediaMetadata(file), getAppConfig(),file.type.startsWith('video/')?captureVideoPoster(file):Promise.resolve(null)]);
  const form = new FormData();
  form.append('metadata', JSON.stringify(metadata));
  if(options.draft)form.append('draft','true');
  form.append('file', file);
  if(poster)form.append('poster',poster,'poster.jpg');
  const response = await fetch('/api/admin/v1/files', { method: 'POST', body: form, credentials: 'same-origin' });
  handleAuthenticationStatus(response);
  const result = await response.json();
  if (response.status === 401) { clearAdminTicket(); window.dispatchEvent(new Event('admin-session-expired')); }
  if (!response.ok) throw new Error(result.error?.message ?? (response.status === 413 ? '文件不能超过 10 MB' : '上传失败'));
  const data = result.data as UploadedFile;
  return { ...data, url: resourceUrl(data.path, config.resourceDomain),posterUrl:data.posterPath?resourceUrl(data.posterPath,config.resourceDomain):undefined };
}

let appConfig: Promise<AppConfig> | undefined;
// 获取综合公开配置，失败后允许下次请求重新加载。
export function getAppConfig(): Promise<AppConfig> {
  return appConfig ??= fetch('/api/v1/config', { cache: 'no-store' }).then(async response => {
    if (!response.ok) throw new Error('读取资源配置失败');
    return (await response.json()).data as AppConfig;
  }).catch(error => { appConfig = undefined; throw error; });
}

// 用资源域名拼接云端路径，本地鉴权路径保持同源。
export function resourceUrl(path: string, domain: string): string {
  return path.startsWith('/api/') ? path : domain + path;
}
