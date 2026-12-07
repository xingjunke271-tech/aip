import { randomUUID } from 'node:crypto';
import { createFile, MP4BoxBuffer, type Movie } from 'mp4box';
import { fileTypeFromBuffer } from 'file-type';
import type pg from 'pg';
import { createStorageRegistry, fileResourcePath, materialObjectKey } from '../../file/storage.js';
import { OpenAIError } from '../providers/openai.js';

// 下载已由供应商权威查询确认的视频，限制时间和体积，不额外拦截资源域名。
async function downloadVideo(source: string, signal: AbortSignal) {
  let response: Response;
  try { response = await fetch(source, { signal: AbortSignal.any([signal, AbortSignal.timeout(120000)]) }); }
  catch { throw new OpenAIError('AI_RESOURCE_DOWNLOAD_FAILED', 502, '视频下载失败或超过 120 秒'); }
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new OpenAIError('AI_RESOURCE_DOWNLOAD_FAILED', 502, `视频下载失败（HTTP ${response.status}）`);
  }
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try {
    for (;;) {
      const part = await reader.read(); if (part.done) break;
      size += part.value.length;
      if (size > 100 * 1024 * 1024) throw new Error('size');
      chunks.push(part.value);
    }
    return Buffer.concat(chunks);
  } catch {
    await reader.cancel().catch(() => undefined);
    throw new OpenAIError('AI_RESOURCE_DOWNLOAD_FAILED', 502, '视频下载中断、超时或超过 100 MB');
  }
}

// 从实际 MP4 文件读取视频宽高与毫秒时长，不以请求参数冒充生成结果。
function videoMetadata(body: Buffer) {
  const parser = createFile(); let movie: Movie | undefined; let invalid = false;
  // 接收完整电影元数据，解析器不会触发额外网络请求。
  parser.onReady = info => { movie = info; };
  // 将解析失败转换为统一的资源错误。
  parser.onError = () => { invalid = true; };
  try { parser.appendBuffer(MP4BoxBuffer.fromArrayBuffer(Uint8Array.from(body).buffer, 0)); parser.flush(); }
  catch { invalid = true; }
  const track = movie?.videoTracks[0];
  const width = track?.video?.width; const height = track?.video?.height;
  const durationMs = track && track.timescale > 0 ? Math.round(track.duration * 1000 / track.timescale) : 0;
  if (invalid || !width || !height || width > 16384 || height > 16384 || !Number.isSafeInteger(durationMs) || durationMs <= 0 || durationMs > 2147483647) {
    throw new OpenAIError('AI_RESOURCE_INVALID', 502, '无法读取生成视频的有效尺寸或时长');
  }
  return { width, height, durationMs };
}

// 转存生成的 MP4 到本地或云存储，真实元数据入库后才返回可用素材。
export async function importGeneratedVideo(pool: pg.Pool, owner: string, taskId: string, source: string, signal: AbortSignal) {
  const body = await downloadVideo(source, signal); const type = await fileTypeFromBuffer(body);
  if (type?.mime !== 'video/mp4') throw new OpenAIError('AI_RESOURCE_INVALID', 502, '生成结果不是支持的 MP4 视频');
  const metadata = videoMetadata(body); signal.throwIfAborted();
  const storage = createStorageRegistry().active; const id = randomUUID(); const key = materialObjectKey('video/mp4',id,'mp4');
  await pool.query("insert into uploaded_files(id,owner_admin_id,provider,location,object_key,original_name,mime_type,size,status,width,height,duration_ms,tags) values($1,$2,$3,$4,$5,$6,'video/mp4',$7,'uploading',$8,$9,$10,$11)", [id, owner, storage.provider, storage.location, key, `FRWI-${taskId}.mp4`, body.length, metadata.width, metadata.height, metadata.durationMs, JSON.stringify(['AI生成'])]);
  try {
    await storage.put(key, body, 'video/mp4'); signal.throwIfAborted();
    await pool.query("update uploaded_files set status='ready' where id=$1", [id]);
  } catch {
    await pool.query("update uploaded_files set status='failed' where id=$1", [id]);
    throw new OpenAIError('AI_RESOURCE_STORE_FAILED', 502, '视频已生成，但资源保存失败，请核对存储服务');
  }
  return { id, path: fileResourcePath({ id, provider: storage.provider, object_key: key }), mimeType: 'video/mp4', size: body.length, ...metadata };
}
