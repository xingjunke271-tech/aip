<script setup lang="ts">
import AdminPagination from './admin/AdminPagination.vue';
import AdminSearchBar from './admin/AdminSearchBar.vue';
import AdminButton from './admin/AdminButton.vue';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import type { ResourceFile } from '@aip/contracts';
import { adminRequest, getAppConfig, resourceUrl, uploadAdminFile } from '../api/admin-api';
import { ElMessage, type UploadRequestOptions } from 'element-plus';
import { Plus } from '@element-plus/icons-vue';
import AdminToolbar from './admin/AdminToolbar.vue';
import { mediaTypes, mediaError, mediaBytesLabel, type MediaFile, type MediaMode } from '../utils/admin-media';
const props=defineProps<{modelValue:boolean;mode:MediaMode;limit:number;pngOnly?:boolean;excludedIds:string[]}>();
const emit=defineEmits<{'update:modelValue':[value:boolean];select:[files:MediaFile[]];busy:[value:boolean]}>();
const rows=ref<ResourceFile[]>([]);const chosen=ref<ResourceFile[]>([]);const type=ref('');const tag=ref('');const page=ref(1);const total=ref(0);const pageSize=ref(12);const domain=ref('');const loading=ref(false);const error=ref('');let sequence=0;
const pending=ref(0);
const accept=computed(()=>props.pngOnly?'image/png':mediaTypes(props.mode).join(','));
const types=computed(()=>props.mode==='all'?['image','video','audio']:props.mode==='media'?['image','video']:[props.mode]);
// 按当前类型和标签分页加载本人素材，忽略过期响应。
async function load(reset=false){
  if(reset)page.value=1;const request=++sequence;loading.value=true;error.value='';
  try{const query=new URLSearchParams({type:type.value,tag:tag.value,page:String(page.value),pageSize:String(pageSize.value)});const [response,config]=await Promise.all([adminRequest<{data:ResourceFile[];pagination:{total:number}}>('/files?'+query),getAppConfig()]);if(request!==sequence||!props.modelValue)return;rows.value=response.data;total.value=response.pagination.total;domain.value=config.resourceDomain;}
  catch(e){if(request===sequence)ElMessage.error(e instanceof Error?e.message:'素材加载失败');}finally{if(request===sequence)loading.value=false;}
}
// 上传前检查类型、大小和剩余选择名额。
function beforeUpload(file:File){if(props.pngOnly && file.type!=='image/png'){error.value='请选择透明背景 PNG';return false;}error.value='';const message=mediaError({mimeType:file.type,size:file.size},props.mode);if(message){error.value=message;return false;}if(chosen.value.length+pending.value>=props.limit){error.value='最多选择 '+props.limit+' 个素材';return false;}pending.value++;emit('busy',true);return true;}
// 保存上传文件并自动勾选，文件选择和剪贴板共用同一上传流程。
async function saveFile(input:File){try{const result=await uploadAdminFile(input);const file:ResourceFile={...result,name:input.name,tags:[],version:1,createdAt:new Date().toISOString()};chosen.value.push(file);tag.value='';type.value=result.mimeType.startsWith('image/')?'image':result.mimeType.startsWith('video/')?'video':'audio';await load(true);return result;}catch(e){ElMessage.error(e instanceof Error?e.message:'上传失败');throw e;}finally{pending.value--;emit('busy',pending.value>0);}}
// 将本地文件选择交给统一上传流程，并通知上传控件完成。
async function upload(options:UploadRequestOptions){const result=await saveFile(options.file);options.onSuccess(result);}
// 在当前素材弹窗内接收剪贴板图片，不影响普通文字粘贴。
function paste(event:ClipboardEvent){
  if(!props.modelValue||event.defaultPrevented||!types.value.includes('image')||!(event.target instanceof Element)||!event.target.closest('.admin-media-picker'))return;
  const files=Array.from(event.clipboardData?.files??[]).filter(file=>file.type.startsWith('image/'));
  if(!files.length)return;event.preventDefault();
  if(pending.value||loading.value)return;
  if(files.length+chosen.value.length>props.limit){error.value='最多选择 '+props.limit+' 个素材';return;}
  const invalid=files.map(file=>mediaError({mimeType:file.type,size:file.size},props.mode)).find(Boolean);
  if(invalid){error.value=invalid;return;}
  void pasteImages(files);
}
// 顺序上传粘贴图片，失败时保留已成功的选择并展示错误。
async function pasteImages(files:File[]){for(const file of files){if(!props.modelValue||!beforeUpload(file))return;try{await saveFile(file);}catch{return;}}}
onMounted(()=>document.addEventListener('paste',paste));
onUnmounted(()=>document.removeEventListener('paste',paste));
// 汇总素材卡片遮罩中的尺寸、大小、时长和标签。
function metadata(file:ResourceFile){const size=file.size>=1048576?(file.size/1048576).toFixed(1)+' MB':Math.max(1,Math.round(file.size/1024))+' KB';return [size,file.width&&file.height?file.width+' × '+file.height:'',file.durationMs!=null?(file.durationMs/1000).toLocaleString('zh-CN',{maximumFractionDigits:2})+' 秒':'',file.tags.join(' · ')].filter(Boolean).join(' · ');}
// 验证素材是否可加入本次选择，已引用的素材不重复添加。
function unavailable(file:ResourceFile){return props.pngOnly && file.mimeType!=='image/png'?'请选择透明背景 PNG':props.excludedIds.includes(file.id)?'已添加':mediaError(file,props.mode);}
// 单选直接替换当前素材，多选在分页间保留勾选并遵守数量上限。
function toggle(file:ResourceFile){if(pending.value||unavailable(file))return;if(props.limit===1){chosen.value=[file];return;}const index=chosen.value.findIndex(item=>item.id===file.id);if(index>=0)chosen.value.splice(index,1);else if(chosen.value.length<props.limit)chosen.value.push(file);else error.value='最多选择 '+props.limit+' 个素材';}
// 确认当前有效选择，只向业务表单回传引用，不复制文件。
function confirm(){const files=chosen.value.filter(file=>!unavailable(file));if(!files.length||files.length>props.limit){error.value='请选择符合要求的素材';return;}emit('select',files.map(file=>({id:file.id,url:resourceUrl(file.path,domain.value),mimeType:file.mimeType,posterUrl:file.posterPath?resourceUrl(file.posterPath,domain.value):undefined,name:file.name,size:file.size,width:file.width,height:file.height,durationMs:file.durationMs})));emit('update:modelValue',false);}
// 重置素材筛选并保留本次已经选中的引用。
function resetFilters(){tag.value='';type.value=types.value.length===1?types.value[0]!:'image';void load(true);}
// 关闭弹窗并使正在加载的结果失效。
function close(){if(pending.value)return;sequence++;emit('update:modelValue',false);}
watch(()=>props.modelValue,open=>{if(open){chosen.value=[];tag.value='';type.value=types.value.length===1?types.value[0]!:'image';void load(true);}else sequence++;});
</script>
<template>
  <el-dialog :model-value="modelValue" title="素材库" :show-close="!pending" :close-on-click-modal="!pending" :close-on-press-escape="!pending" class="admin-media-picker" width="min(880px, calc(100vw - 32px))" append-to-body destroy-on-close @close="close">
    <AdminSearchBar :loading="loading||pending>0" @search="load(true)" @reset="resetFilters"><el-form-item label="类型"><el-select v-model="type" @change="load(true)"><el-option v-if="mode==='all'" label="全部" value="" /><el-option v-for="value in types" :key="value" :value="value" :label="{image:'图片',video:'视频',audio:'音频'}[value]" /></el-select></el-form-item><el-form-item label="标签"><el-input v-model="tag" placeholder="标签" maxlength="20" clearable /></el-form-item></AdminSearchBar>
    <AdminToolbar><el-upload :accept="accept" :multiple="limit>1" :show-file-list="false" :before-upload="beforeUpload" :http-request="upload" :disabled="pending>0||loading||chosen.length>=limit"><AdminButton type="primary" :icon="Plus" :loading="pending>0" :disabled="loading||chosen.length>=limit">{{mode==='image'?'上传图片':mode==='video'?'上传视频':mode==='audio'?'上传音频':'上传素材'}}</AdminButton></el-upload></AdminToolbar>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <div v-loading="loading" class="picker-grid">
      <article v-for="file in rows" :key="file.id" class="picker-item" :class="{chosen:chosen.some(item=>item.id===file.id),unavailable:!!unavailable(file)}">
        <div class="picker-preview"><el-image v-if="file.mimeType.startsWith('image/')" :src="resourceUrl(file.path,domain)" fit="contain" :preview-src-list="[resourceUrl(file.path,domain)]" preview-teleported /><video v-else-if="file.mimeType.startsWith('video/')" :src="resourceUrl(file.path,domain)" :poster="file.posterPath?resourceUrl(file.posterPath,domain):undefined" controls preload="metadata" /><audio v-else :src="resourceUrl(file.path,domain)" controls preload="none" /></div>
        <span class="picker-kind">{{file.mimeType.startsWith('image/')?'图片':file.mimeType.startsWith('video/')?'视频':'音频'}}</span>
        <el-radio v-if="limit===1" class="picker-select" :model-value="chosen[0]?.id" :value="file.id" :aria-label="'选择'+file.name" :disabled="pending>0||!!unavailable(file)" @change="toggle(file)" />
        <el-checkbox v-else class="picker-select" :aria-label="'选择'+file.name" :model-value="chosen.some(item=>item.id===file.id)" :disabled="pending>0||!!unavailable(file)||(!chosen.some(item=>item.id===file.id)&&chosen.length>=limit)" @change="toggle(file)" />
        <div class="picker-caption"><strong :title="file.name">{{file.name}}</strong><small :title="`${mediaBytesLabel(file.size)} · ${metadata(file)}`">{{metadata(file)}}</small><small v-if="unavailable(file)">{{unavailable(file)}}</small></div>
      </article>
    </div>
    <el-empty v-if="!rows.length&&!loading" description="暂无符合条件的素材" /><AdminPagination v-model:current-page="page" :total="total" variant="cards" :show-sizes="false" :page-size="12" layout="total, prev, pager, next" :disabled="loading||pending>0" @current-change="load()" />
    <template #footer><span class="picker-count">已选 {{chosen.length}} / {{limit}}</span><AdminButton :disabled="pending>0" @click="close">取消</AdminButton><AdminButton type="primary" :disabled="!chosen.length||pending>0" @click="confirm">确定</AdminButton></template>
  </el-dialog>
</template>
<style scoped>
.picker-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:16px 0;min-height:120px}
.picker-item{position:relative;aspect-ratio:1;min-width:0;overflow:hidden;border:2px solid transparent;border-radius:9px;background:var(--el-fill-color-light);box-shadow:0 0 0 1px var(--el-border-color-lighter);box-sizing:border-box}
.picker-item.chosen{border-color:var(--el-color-primary);box-shadow:0 0 0 1px var(--el-color-primary)}
.picker-item.unavailable .picker-preview{opacity:.5}
.picker-preview{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}
.picker-preview :is(.el-image,video){width:100%;height:100%;object-fit:contain}
.picker-preview audio{width:calc(100% - 12px);margin-bottom:32px}
.picker-kind{position:absolute;top:8px;left:8px;padding:2px 6px;border-radius:4px;background:rgb(0 0 0 / 40%);color:#fff;font-size:10px;pointer-events:none}
.picker-select{position:absolute;right:8px;top:8px;height:20px;padding:0 2px;border-radius:4px;margin:0;background:rgb(255 255 255 / 85%)}
.picker-select :deep(.el-radio__label){display:none}
.picker-caption{position:absolute;bottom:0;left:0;right:0;padding:20px 10px 10px;background:linear-gradient(transparent,rgb(0 0 0 / 72%));color:#fff;pointer-events:none}
.picker-caption strong,.picker-caption small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:1.6}
.picker-caption strong{font-size:12px;font-weight:500}.picker-caption small{font-size:10px;color:rgb(255 255 255 / 80%);margin-top:3px}
.picker-count{margin-right:12px;color:var(--el-text-color-secondary);font-size:12px}
@media(max-width:600px){.picker-grid{gap:6px}.picker-caption{padding:14px 5px 5px}.picker-caption strong{font-size:10px}.picker-caption small{display:none}.picker-kind{left:4px;top:4px;padding:1px 3px;font-size:9px}.picker-select{right:4px;top:4px}}
</style>
