import type { MediaMetadata } from '@aip/contracts';

// 上传前读取图片宽高或音视频元数据，完成及失败时均释放本地文件引用。
export function readMediaMetadata(file: File): Promise<MediaMetadata> {
  return new Promise((resolve, reject) => {
    const image = file.type.startsWith('image/');
    const video = file.type.startsWith('video/');
    if (!image && !video && !file.type.startsWith('audio/')) {
      reject(new Error('无法读取该文件的媒体信息'));
      return;
    }
    const url = URL.createObjectURL(file);
    const element = image ? new Image() : document.createElement(video ? 'video' : 'audio');
    let ended = false;
    const timer = window.setTimeout(() => finish(undefined, '读取媒体信息超时，请重新选择文件'), 15000);
    // 统一结束元数据读取并回收资源，避免多次事件导致重复提交。
    function finish(metadata?: MediaMetadata, message?: string) {
      if (ended) return;
      ended = true;
      window.clearTimeout(timer);
      element.onload = null;
      element.onerror = null;
      if (element instanceof HTMLMediaElement) {
        element.onloadedmetadata = null;
        element.ondurationchange = null;
        element.removeAttribute('src');
        element.load();
      } else element.src = '';
      URL.revokeObjectURL(url);
      if (metadata) resolve(metadata);
      else reject(new Error(message ?? '无法读取媒体信息，请确认文件可以正常打开'));
    }
    // 仅在对应类型的必要信息齐全时允许上传。
    function capture() {
      if (element instanceof HTMLImageElement) {
        if (element.naturalWidth > 0 && element.naturalHeight > 0) finish({ width: element.naturalWidth, height: element.naturalHeight, durationMs: null });
        else finish();
        return;
      }
      const width = element instanceof HTMLVideoElement ? element.videoWidth : null;
      const height = element instanceof HTMLVideoElement ? element.videoHeight : null;
      if (video && (!width || !height)) return;
      if (!Number.isFinite(element.duration) || element.duration <= 0) return;
      const durationMs = Math.max(1, Math.round(element.duration * 1000));
      if (durationMs > 2147483647) { finish(undefined, '文件时长超出支持范围'); return; }
      finish({ width, height, durationMs });
    }
    element.onerror = () => finish();
    if (element instanceof HTMLImageElement) element.onload = capture;
    else {
      element.preload = 'metadata';
      element.onloadedmetadata = capture;
      element.ondurationchange = capture;
    }
    element.src = url;
  });
}

// 从视频前段截取最长边不超过 720 像素的 JPEG 封面，并释放解码资源。
export function captureVideoPoster(file:File):Promise<Blob>{return new Promise((resolve,reject)=>{
  const url=URL.createObjectURL(file);const video=document.createElement('video');let ended=false;let capturing=false;
  const timer=window.setTimeout(()=>finish(undefined,'截取视频封面超时，请重新选择文件'),15000);
  // 结束截帧并释放本地视频和计时器。
  function finish(blob?:Blob,message='无法截取视频封面，请确认视频可正常播放'){if(ended)return;ended=true;clearTimeout(timer);video.onloadeddata=null;video.onseeked=null;video.onerror=null;video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url);if(blob)resolve(blob);else reject(new Error(message));}
  // 将已解码的视频帧缩放并编码为封面。
  function capture(){if(ended||capturing)return;capturing=true;try{if(!video.videoWidth||!video.videoHeight){finish();return;}const scale=Math.min(1,720/Math.max(video.videoWidth,video.videoHeight));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(video.videoWidth*scale));canvas.height=Math.max(1,Math.round(video.videoHeight*scale));const context=canvas.getContext('2d');if(!context){finish();return;}context.drawImage(video,0,0,canvas.width,canvas.height);canvas.toBlob(blob=>finish(blob??undefined),'image/jpeg',.82);}catch{finish();}}
  video.preload='auto';video.muted=true;video.playsInline=true;video.onerror=()=>finish();video.onseeked=capture;
  video.onloadeddata=()=>{if(video.currentTime>0)return;const target=Number.isFinite(video.duration)?Math.min(1,video.duration/2):0;if(target>0)video.currentTime=target;else capture();};video.src=url;
});}
