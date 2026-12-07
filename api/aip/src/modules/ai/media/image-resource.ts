import { randomUUID } from 'node:crypto';
import { imageSize } from 'image-size';
import { fileTypeFromBuffer } from 'file-type';
import type pg from 'pg';
import { createStorageRegistry, fileResourcePath, materialObjectKey } from '../../file/storage.js';
import { OpenAIError } from '../providers/openai.js';

// 下载已由供应商任务查询确认的图片，不重复执行域名、IP 或 DNS 拦截。
async function downloadImage(value: string, signal: AbortSignal): Promise<Buffer> {
  let response:Response;
  try { response=await fetch(value,{signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])}); }
  catch { throw new OpenAIError('AI_RESOURCE_DOWNLOAD_FAILED',502,'图片下载失败或超时'); }
  if(!response.ok||!response.body){await response.body?.cancel();throw new OpenAIError('AI_RESOURCE_DOWNLOAD_FAILED',502,'图片下载失败');}
  const chunks:Uint8Array[]=[];let size=0;const reader=response.body.getReader();
  try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>10*1024*1024)throw new Error('too large');chunks.push(part.value);}return Buffer.concat(chunks);}
  catch{await reader.cancel().catch(()=>undefined);throw new OpenAIError('AI_RESOURCE_DOWNLOAD_FAILED',502,'图片下载中断或超出 10 MB');}
}

// 下载供应商完成图片并检查真实格式、尺寸和大小。
export async function readGeneratedImage(source:string,signal:AbortSignal) {
  const body = await downloadImage(source, signal);
  const type = await fileTypeFromBuffer(body);
  if (!type || !['image/png','image/jpeg','image/webp'].includes(type.mime)) throw new OpenAIError('AI_RESOURCE_INVALID',502,'生成结果不是支持的图片');
  let dimensions: ReturnType<typeof imageSize>;
  try { dimensions = imageSize(body); } catch { throw new OpenAIError('AI_RESOURCE_INVALID',502,'无法读取生成图片尺寸'); }
  if (!dimensions.width || !dimensions.height || dimensions.width > 16384 || dimensions.height > 16384) throw new OpenAIError('AI_RESOURCE_INVALID',502,'生成图片尺寸无效');
  signal.throwIfAborted();
  const metadata = { width: dimensions.width, height: dimensions.height, durationMs: null };
  return {body,type,metadata};
}

// 下载供应商完成图片，读取真实尺寸后保存到后台素材库。
export async function importGeneratedImage(pool: pg.Pool, owner: string, taskId: string, source: string, signal: AbortSignal) {
  const {body,type,metadata}=await readGeneratedImage(source,signal);
  const storage = createStorageRegistry().active; const id = randomUUID(); const key = materialObjectKey(type.mime,id,type.ext);
  await pool.query("insert into uploaded_files(id,owner_admin_id,provider,location,object_key,original_name,mime_type,size,status,width,height,tags) values($1,$2,$3,$4,$5,$6,$7,$8,'uploading',$9,$10,$11)", [id,owner,storage.provider,storage.location,key,`FRWI-${taskId}.${type.ext}`,type.mime,body.length,metadata.width,metadata.height,JSON.stringify(['AI生成'])]);
  try { await storage.put(key,body,type.mime); signal.throwIfAborted(); await pool.query("update uploaded_files set status='ready' where id=$1",[id]); }
  catch { await pool.query("update uploaded_files set status='failed' where id=$1",[id]); throw new OpenAIError('AI_RESOURCE_STORE_FAILED',502,'图片已生成，但资源保存失败'); }
  return { id, path: fileResourcePath({id,provider:storage.provider,object_key:key}), mimeType:type.mime,size:body.length,...metadata };
}
