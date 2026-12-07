import { randomUUID } from 'node:crypto';
import { fileTypeFromBuffer } from 'file-type';
import { parseBuffer } from 'music-metadata';
import type pg from 'pg';
import { createStorageRegistry, fileResourcePath, materialObjectKey } from '../../file/storage.js';
import { OpenAIError } from '../providers/openai.js';

// 下载经供应商查询确认的音频，不增加域名拦截，限制下载时间与体积。
async function downloadAudio(source: string, signal: AbortSignal) {
  let response: Response;
  try { response = await fetch(source, { signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]) }); }
  catch { throw new OpenAIError('AI_RESOURCE_DOWNLOAD_FAILED', 502, '音频下载失败或超过 60 秒'); }
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new OpenAIError('AI_RESOURCE_DOWNLOAD_FAILED', 502, `音频下载失败（HTTP ${response.status}）`);
  }
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try {
    for (;;) {
      const part = await reader.read(); if (part.done) break;
      size += part.value.length; if (size > 20 * 1024 * 1024) throw new Error('size');
      chunks.push(part.value);
    }
    return Buffer.concat(chunks);
  } catch {
    await reader.cancel().catch(() => undefined);
    throw new OpenAIError('AI_RESOURCE_DOWNLOAD_FAILED', 502, '音频下载中断、超时或超过 20 MB');
  }
}

// 读取供应商音频并检查真实格式和时长。
export async function readGeneratedAudio(source:string,signal:AbortSignal) {
  const body = await downloadAudio(source, signal); const type = await fileTypeFromBuffer(body);
  if (!type || !['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/ogg', 'audio/flac', 'audio/x-m4a', 'audio/mp4', 'audio/opus'].includes(type.mime)) {
    throw new OpenAIError('AI_RESOURCE_INVALID', 502, '合成结果不是支持的音频文件');
  }
  let durationMs: number;
  try { const metadata = await parseBuffer(body, { mimeType: type.mime, size: body.length }, { duration: true, skipCovers: true }); durationMs = Math.round((metadata.format.duration ?? 0) * 1000); }
  catch { throw new OpenAIError('AI_RESOURCE_INVALID', 502, '无法读取合成音频时长'); }
  if (!Number.isSafeInteger(durationMs) || durationMs <= 0 || durationMs > 2147483647) throw new OpenAIError('AI_RESOURCE_INVALID', 502, '合成音频时长无效');
  signal.throwIfAborted();
  return {body,type,durationMs};
}

// 转存校验后的音频并发布到后台素材库。
export async function importGeneratedAudio(pool: pg.Pool, owner: string, taskId: string, source: string, signal: AbortSignal) {
  const {body,type,durationMs}=await readGeneratedAudio(source,signal);
  const storage = createStorageRegistry().active; const id = randomUUID(); const key = materialObjectKey(type.mime,id,type.ext);
  await pool.query("insert into uploaded_files(id,owner_admin_id,provider,location,object_key,original_name,mime_type,size,status,duration_ms,tags) values($1,$2,$3,$4,$5,$6,$7,$8,'uploading',$9,$10)", [id, owner, storage.provider, storage.location, key, `FRWI-${taskId}.${type.ext}`, type.mime, body.length, durationMs, JSON.stringify(['AI生成'])]);
  try { await storage.put(key, body, type.mime); signal.throwIfAborted(); await pool.query("update uploaded_files set status='ready' where id=$1", [id]); }
  catch {
    await pool.query("update uploaded_files set status='failed' where id=$1", [id]);
    throw new OpenAIError('AI_RESOURCE_STORE_FAILED', 502, '音频已生成，但资源保存失败，请核对存储服务');
  }
  return { id, path: fileResourcePath({ id, provider: storage.provider, object_key: key }), mimeType: type.mime, size: body.length, width: null, height: null, durationMs };
}
