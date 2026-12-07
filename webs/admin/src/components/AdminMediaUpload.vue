<script setup lang="ts">
import AdminButton from './admin/AdminButton.vue';
import { computed, ref, watch } from 'vue';
import { Plus, Delete, ZoomIn, Headset, VideoPlay } from '@element-plus/icons-vue';
import { ElMessage, type UploadRequestOptions } from 'element-plus';
import { uploadAdminFile } from '../api/admin-api';
import AdminMediaPicker from './AdminMediaPicker.vue';
import { mediaTypes, mediaError, type MediaFile, type MediaMode } from '../utils/admin-media';
export type { MediaFile } from '../utils/admin-media';


const props = withDefaults(defineProps<{ modelValue: MediaFile[]; mode: MediaMode; disabled: boolean; limit: number; hint?:string;pngOnly?:boolean;library?:boolean;draft?:boolean;aspectRatio?:'1:1'|'3:4' }>(), { library: true,aspectRatio:'1:1' });
const emit = defineEmits<{ 'update:modelValue': [files: MediaFile[]]; busy: [value: boolean] }>();
const pending = ref(0);
const currentFiles = ref<MediaFile[]>([...props.modelValue]);
watch(() => props.modelValue, (files) => { currentFiles.value = [...files]; });
const error = ref('');
const pickerOpen=ref(false);
const previewFile=ref<MediaFile|null>(null);
const accept=computed(()=>mediaTypes(props.mode).join(','));
// 上传前验证素材类别、单文件大小和数量限制。
function beforeUpload(file: File) {
  error.value = '';
  if(props.disabled)return false;
  const message=mediaError({mimeType:file.type,size:file.size},props.mode);if(message){error.value=message;return false;}
  if (currentFiles.value.length + pending.value >= props.limit) { error.value = `最多上传 ${props.limit} 个素材`; return false; }
  pending.value++; emit('busy', true);
  return true;
}
// 通过统一接口上传素材并回传可预览的文件标识。
async function upload(options: UploadRequestOptions) {
  try {
    const result = await uploadAdminFile(options.file,{draft:props.draft});
    currentFiles.value = [...currentFiles.value, { ...result, name: options.file.name }];
    emit('update:modelValue', currentFiles.value);
    options.onSuccess(result);
  } catch (e) { ElMessage.error((e as Error).message); throw e; }
  finally { pending.value--; emit('busy', pending.value > 0); }
}
// 合并素材库选择，按当前数量与类型重新确认并去重。
function selectFiles(files:MediaFile[]){
  if(props.disabled||pending.value)return;
  const added:MediaFile[]=[];
  for(const file of files){if(currentFiles.value.some(item=>item.id===file.id)||added.some(item=>item.id===file.id))continue;const message=mediaError({mimeType:file.mimeType,size:file.size??0},props.mode);if(message){error.value=message;return;}added.push(file);}
  if(currentFiles.value.length+added.length>props.limit){error.value='超过素材数量上限';return;}currentFiles.value=[...currentFiles.value,...added];emit('update:modelValue',currentFiles.value);
}
// 展示上传时取得的尺寸和时长，历史缺失信息不做估算。
function metadataLabel(file: MediaFile) {
  const size = file.width && file.height ? `${file.width} × ${file.height}` : '';
  const duration = file.durationMs != null ? `${(file.durationMs / 1000).toLocaleString('zh-CN', { maximumFractionDigits: 3 })} 秒` : '';
  return [size, duration].filter(Boolean).join(' · ');
}
// 仅移除当前草稿中的引用，不删除已发布内容可能使用的存储文件。
function remove(id: string) { currentFiles.value = currentFiles.value.filter((file) => file.id !== id); emit('update:modelValue', currentFiles.value); }
</script>

<template>
  <div class="media-uploader" :class="{'audio-uploader':mode==='audio','portrait-uploader':aspectRatio==='3:4'}">
    <div class="media-grid">
      <div v-for="file in modelValue" :key="file.id" class="media-item" :class="{'audio-item':file.mimeType.startsWith('audio/')}">
        <el-image v-if="file.mimeType.startsWith('image/')" :src="file.url" fit="contain" />
        <el-image v-else-if="file.mimeType.startsWith('video/')" :src="file.posterUrl" fit="contain"><template #error><span class="media-video-placeholder">视频</span></template></el-image>
        <el-icon v-else class="media-audio-icon" aria-label="音频素材"><Headset /></el-icon>
        <small v-if="metadataLabel(file)" class="media-metadata">{{metadataLabel(file)}}</small>
        <div class="media-actions">
          <AdminButton link :icon="file.mimeType.startsWith('image/')?ZoomIn:VideoPlay" :aria-label="(file.mimeType.startsWith('image/')?'预览':'播放')+file.name" :title="file.mimeType.startsWith('image/')?'预览':'播放'" @click="previewFile=file" />
          <AdminButton v-if="!disabled" link :icon="Delete" :disabled="pending>0" :aria-label="'移除'+file.name" title="删除" @click="remove(file.id)" />
        </div>
      </div>
      <AdminButton v-if="library!==false&&!disabled&&modelValue.length<limit" class="media-upload-tile" @click="pickerOpen=true"><el-icon class="media-upload-icon"><Plus /></el-icon><span>{{mode==='image'?'上传图片':mode==='video'?'上传视频':mode==='audio'?'上传音频':'上传素材'}}</span></AdminButton>
      <el-upload v-if="library===false && !disabled && modelValue.length < limit" :accept="accept" :multiple="mode !== 'audio'" :show-file-list="false" :before-upload="beforeUpload" :http-request="upload" :disabled="pending > 0" class="media-upload-control">
        <AdminButton class="media-upload-tile" :loading="pending > 0"><el-icon v-if="!pending" class="media-upload-icon"><Plus /></el-icon><span>{{ pending ? '正在上传' : mode === 'image' ? '上传图片' : mode === 'video' ? '上传视频' : mode === 'audio' ? '上传音频' : '上传素材' }}</span></AdminButton>
      </el-upload>
    </div>
    <p v-if="hint" class="upload-hint">{{hint}}</p>
    <p v-else class="upload-hint">{{mode==='image'?'JPG、PNG、WebP、GIF，每张不超过 2 MB':mode==='video'?'MP4，每个不超过 10 MB':mode==='audio'?'MP3、WAV、OGG，每个不超过 10 MB':'图片每张不超过 2 MB，视频及音频每个不超过 10 MB'}}，最多 {{limit}} 个<span v-if="aspectRatio==='3:4'">；图片、视频推荐比例 3:4</span></p>
    <AdminMediaPicker v-model="pickerOpen" :mode="mode" :limit="Math.max(0,limit-modelValue.length)" :png-only="pngOnly" :excluded-ids="modelValue.map(file=>file.id)" @select="selectFiles" @busy="emit('busy',$event)" />
    <el-image-viewer v-if="previewFile?.mimeType.startsWith('image/')" :url-list="[previewFile.url]" teleported @close="previewFile=null" />
    <el-dialog :model-value="!!previewFile&&!previewFile.mimeType.startsWith('image/')" title="素材预览" width="min(720px,calc(100vw - 32px))" append-to-body destroy-on-close @closed="previewFile=null">
      <video v-if="previewFile?.mimeType.startsWith('video/')" :src="previewFile.url" :poster="previewFile.posterUrl" class="media-player" controls autoplay />
      <audio v-else-if="previewFile" :src="previewFile.url" class="media-player" controls autoplay />
    </el-dialog>
    <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon />
  </div>
</template>

<style scoped>
.media-uploader{width:100%;min-width:0}.media-grid{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start}
.media-item{position:relative;display:flex;align-items:center;justify-content:center;width:180px;height:180px;box-sizing:border-box;overflow:hidden;border:1px solid var(--el-border-color);border-radius:8px;background:var(--el-fill-color-light)}
.media-item .el-image{display:block;width:100%;height:100%;object-fit:contain}.media-audio-icon{font-size:32px;color:var(--el-color-primary)}
.media-metadata{position:absolute;bottom:0;left:0;right:0;padding:18px 8px 7px;background:linear-gradient(transparent,rgb(0 0 0 / 65%));font-size:11px;color:#fff;line-height:1.5;pointer-events:none}
.media-actions{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:18px;background:rgb(0 0 0 / 38%);opacity:0;pointer-events:none;transition:opacity .15s}
.media-item:hover .media-actions,.media-item:focus-within .media-actions{opacity:1;pointer-events:auto}
.media-actions .admin-button{color:#fff;font-size:20px;margin:0;padding:8px}.media-actions .admin-button:hover{color:#c6d1ff}.media-actions .admin-button:disabled{color:rgb(255 255 255 / 45%)}
.media-actions:has(.admin-button:focus-visible){opacity:1;pointer-events:auto}
.media-video-placeholder{display:grid;place-items:center;width:100%;height:100%;font-size:13px;color:var(--el-text-color-secondary)}
.media-player{display:block;width:100%;max-height:65dvh;object-fit:contain}
.upload-hint{color:var(--el-text-color-secondary);font-size:12px;line-height:1.6;margin:8px 0}.media-upload-control{padding:0}
.media-upload-tile.admin-button{width:180px;height:180px;border:1px dashed var(--el-border-color);border-radius:8px;background:var(--el-fill-color-lighter);color:var(--el-text-color-secondary);white-space:normal}
.media-upload-tile :deep(>span){display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px}
.media-upload-tile.admin-button:hover{border-color:var(--el-color-primary);color:var(--el-color-primary);background:var(--el-color-primary-light-9)}
.media-upload-icon{font-size:28px}
@media(hover:none){.media-actions{inset:0 0 auto auto;opacity:1;pointer-events:auto;gap:4px;border-bottom-left-radius:8px}.media-actions .admin-button{font-size:17px;padding:8px}}
@media(max-width:480px){.media-item,.media-upload-tile.admin-button{width:160px;height:160px}}
.media-item.audio-item,.audio-uploader .media-upload-tile.admin-button{width:min(280px,100%);height:88px}
.audio-uploader .media-upload-tile :deep(>span){flex-direction:row;gap:10px}
.audio-uploader .media-upload-icon{font-size:22px}
.audio-uploader .media-upload-control{max-width:100%}
.audio-uploader .media-upload-control :deep(.el-upload){max-width:100%}
.portrait-uploader .media-item:not(.audio-item),.portrait-uploader .media-upload-tile.admin-button{height:auto;aspect-ratio:3 / 4}
</style>
