import type pg from 'pg';
import { fileResourcePath, readResourceDomain } from '../../file/storage.js';
import { OpenAIError } from '../providers/openai.js';
// 校验素材归属与类别，拼接供应商可读取的 CDN 地址。
async function referenceUrl(pool:pg.Pool,owner:string,id:string,kind:'image'|'audio'):Promise<string>{
  const rows=(await pool.query("select id,provider,object_key,mime_type,size from uploaded_files where id=$1 and owner_admin_id=$2 and status='ready' and deleted_at is null",[id,owner])).rows;
  if(rows.length!==1)throw new OpenAIError('AI_REFERENCE_NOT_FOUND',404,'参考素材不存在或无权使用');
  const file=rows[0];
  if(!file.mime_type.startsWith(kind+'/')||Number(file.size)>(kind==='image'?2:10)*1024*1024)throw new OpenAIError('AI_REFERENCE_INVALID',400,kind==='image'?'请选择 2 MB 以内的图片素材':'请选择 10 MB 以内的音频素材');
  if(file.provider==='local')throw new OpenAIError('AI_REFERENCE_NOT_PUBLIC',400,'本地素材无法被 AI 供应商读取，请配置公开 CDN 存储后使用参考素材生成');
  const domain=readResourceDomain();if(!domain)throw new OpenAIError('AI_REFERENCE_NOT_PUBLIC',400,'请先配置可公开读取的素材 CDN 域名');
  return domain+fileResourcePath(file);
}

// 在图片生成的同步和异步入口校验单张参考图并取得公开地址。
export function imageReferenceUrl(pool:pg.Pool,owner:string,id:string):Promise<string>{return referenceUrl(pool,owner,id,'image');}
// 在语音合成的同步和异步入口校验参考音频并取得公开地址。
export function audioReferenceUrl(pool:pg.Pool,owner:string,id:string):Promise<string>{return referenceUrl(pool,owner,id,'audio');}
