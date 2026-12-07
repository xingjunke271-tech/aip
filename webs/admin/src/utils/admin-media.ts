import type { MediaMetadata } from '@aip/contracts';
export type MediaMode='image'|'video'|'audio'|'media'|'all';
export type MediaFile={id:string;url:string;posterUrl?:string;mimeType:string;name:string;size?:number}&Partial<MediaMetadata>;
const types={image:['image/jpeg','image/png','image/webp','image/gif'],video:['video/mp4'],audio:['audio/mpeg','audio/ogg','audio/wav','audio/x-wav']};
const imageUploadLimit = 2 * 1024 * 1024;

// 用精确字节数展示文件大小，便于核对上传上限。
export function mediaBytesLabel(size: number): string {
  return `${size.toLocaleString('zh-CN')} 字节`;
}
// 返回上传与素材选择共用的类型列表。
export function mediaTypes(mode:MediaMode):string[]{return mode==='all'?[...types.image,...types.video,...types.audio]:mode==='media'?[...types.image,...types.video]:types[mode];}
// 按业务类型和大小规则验证上传文件及已存素材。
export function mediaError(file:{mimeType:string;size:number},mode:MediaMode):string{
  if(!mediaTypes(mode).includes(file.mimeType))return '素材类型不符合当前要求';
  if(file.mimeType.startsWith('image/')){
    return file.size > imageUploadLimit ? `图片不能超过 2 MB（${mediaBytesLabel(imageUploadLimit)}），当前为 ${mediaBytesLabel(file.size)}` : '';
  }
  if(file.size>10*1024*1024)return '视频或音频不能超过 10 MB';
  return '';
}
