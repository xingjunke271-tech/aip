import type pg from 'pg';
import type { ChatPhotoSettings } from '@aip/contracts';
import { z } from 'zod';

const starterPresets:ChatPhotoSettings['presets']=[
  {id:'8f628b5a-cc86-49c1-b859-372f2259e72f',name:'窗边自拍',description:'靠在窗边看向镜头，柔和自然光，半身自拍。',
    prompt:'在有柔和自然光的窗边，身穿日常便装，神情放松，视线看向镜头，正面半身自拍。'},
  {id:'285cdb37-26ee-48e8-965b-e886aee405be',name:'街头全身照',description:'傍晚走在街头，日常穿搭，全身入镜。',
    prompt:'傍晚街头，自然步态，日常穿搭，从头到脚完整入镜，背景自然虚化。'},
];

export const photoSettingsInput = z.object({
  version:z.number().int().nonnegative(),
  cost:z.number().int().min(1).max(100000),
  presets:z.array(z.object({
    id:z.uuid(),name:z.string().trim().min(1).max(60),
    description:z.string().trim().min(1).max(200),prompt:z.string().trim().min(1).max(2000),
  }).strict()).max(30),
}).strict().refine(settings=>new Set(settings.presets.map(preset=>preset.id)).size===settings.presets.length);

// 读取已发布券价和预设，首次使用提供可由后台调整的默认方案。
export async function readChatPhotoSettings(db: Pick<pg.Pool,'query'>): Promise<ChatPhotoSettings> {
  const {rows} = await db.query<{version:number;runtime:{cost:number;presets:ChatPhotoSettings['presets']}}>(
    "select version,runtime from ai_settings where id='chat-photo'");
  if (rows.length>1) throw new Error('Duplicate photo settings');
  if (!rows[0]) return {version:0,cost:1,presets:starterPresets};
  return photoSettingsInput.parse({...rows[0].runtime,version:rows[0].version});
}
