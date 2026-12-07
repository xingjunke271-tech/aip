<script setup lang="ts">
import AdminActions from '../../components/admin/AdminActions.vue';
import AdminToolbar from '../../components/admin/AdminToolbar.vue';
import AdminPagination from '../../components/admin/AdminPagination.vue';
import AdminSearchBar from '../../components/admin/AdminSearchBar.vue';
import AdminButton from '../../components/admin/AdminButton.vue';
import { computed, ref, watch } from 'vue';
import { Plus, PriceTag, Delete } from '@element-plus/icons-vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { ResourceFile } from '@aip/contracts';
import AdminMediaUpload, { type MediaFile } from '../../components/AdminMediaUpload.vue';
import { mediaBytesLabel } from '../../utils/admin-media';
import { adminRequest, getAppConfig, resourceUrl } from '../../api/admin-api';

const props = defineProps<{ refreshKey: number; mobile: boolean }>();
const rows = ref<ResourceFile[]>([]);
const domain = ref('');
const loading = ref(false);
const error = ref('');
const type = ref('');
const keyword = ref('');
const tag = ref('');
const page = ref(1);
const pageSize = ref(12);
const total = ref(0);
const uploadOpen = ref(false);
const uploading = ref(false);
const committing=ref(false);const uploadError=ref('');
const uploaded = ref<MediaFile[]>([]);
const editing = ref<ResourceFile | null>(null);
const editTags = ref<string[]>([]);
const saving = ref(false);
const deleting=ref('');
const tagError = ref('');
const tagOptions = computed(() => [...new Set(rows.value.flatMap(file => file.tags))]);
let sequence = 0;
// 分页查询当前管理员的资源，忽略迟到响应。
async function reload(reset = false) {
  if (reset) page.value = 1;
  const initial=sequence===0;const request = ++sequence;
  loading.value = true; error.value = '';
  try {
    const query = new URLSearchParams({ type: type.value, keyword: keyword.value, tag: tag.value, page: String(page.value), pageSize: String(pageSize.value), includeChatPhotos: '1' });
    const [result, config] = await Promise.all([adminRequest<{ data: ResourceFile[]; pagination: { total: number } }>(`/files?${query}`), getAppConfig()]);
    if (request !== sequence) return;
    rows.value = result.data; total.value = result.pagination.total; domain.value = config.resourceDomain;
  } catch (e) { if (request === sequence){if(initial)error.value=(e as Error).message;else ElMessage.error((e as Error).message);} }
  finally { if (request === sequence) loading.value = false; }
}
// 清空筛选条件并返回第一页。
function reset() { type.value = ''; keyword.value = ''; tag.value = ''; void reload(true); }
// 打开本次上传抽屉。
function openUpload() { uploaded.value = []; uploadError.value='';uploadOpen.value = true; }
// 记录暂存上传状态，完成提交前不刷新正式素材列表。
function uploadBusy(value: boolean) { uploading.value = value; }
// 关闭抽屉前确认放弃尚未提交的暂存素材。
async function closeUpload(done:()=>void){if(uploading.value||committing.value)return;if(uploaded.value.length){try{await ElMessageBox.confirm('文件尚未提交，关闭后不会加入素材库。确认关闭？','关闭上传',{type:'warning',confirmButtonText:'关闭',cancelButtonText:'继续上传'});}catch{return;}}done();}
// 将当前仍在预览列表的暂存文件一次性提交到正式素材库。
async function commitUpload(){if(uploading.value||committing.value)return;if(!uploaded.value.length){uploadOpen.value=false;return;}committing.value=true;uploadError.value='';try{await adminRequest('/files/commit',{ids:uploaded.value.map(file=>file.id)});uploadOpen.value=false;uploaded.value=[];ElMessage.success('已提交到素材库');await reload(true);}catch(e){ElMessage.error(e instanceof Error?e.message:'提交失败，请重试');}finally{committing.value=false;}}
// 打开资源标签编辑窗口。
function edit(file: ResourceFile) { editing.value = file; editTags.value = [...file.tags]; tagError.value = ''; }
// 关闭标签窗口时保留正在提交的表单。
function closeTags(value: boolean) { if (!value && !saving.value) editing.value = null; }
// 按资源版本保存标签，冲突时保留输入供用户处理。
async function saveTags() {
  if (!editing.value || saving.value) return;
  const tags = [...new Set(editTags.value.map(value => value.trim()).filter(Boolean))];
  if (tags.length > 10 || tags.some(value => value.length > 20)) { tagError.value = '最多 10 个标签，每个不超过 20 字'; return; }
  saving.value = true; tagError.value = '';
  try {
    await adminRequest(`/files/${editing.value.id}/tags`, { version: editing.value.version, tags });
    editing.value = null; ElMessage.success('标签已保存'); await reload();
  } catch (e) { ElMessage.error((e as Error).message); }
  finally { saving.value = false; }
}
// 确认后按资源版本删除本人素材，并修正删除后为空的页码。
async function removeFile(file:ResourceFile){
  if(deleting.value)return;
  try{await ElMessageBox.confirm('确认删除“'+file.name+'”？删除后将从素材库移除，已有引用不受影响。','删除素材',{type:'warning',confirmButtonText:'删除',cancelButtonText:'取消'});}catch{return;}
  if(deleting.value)return;deleting.value=file.id;
  try{await adminRequest('/files/'+file.id+'/delete',{version:file.version});if(editing.value?.id===file.id)editing.value=null;if(rows.value.length===1&&page.value>1)page.value--;ElMessage.success('素材已删除');await reload();}catch(e){ElMessage.error(e instanceof Error?e.message:'删除失败');}finally{deleting.value='';}
}
// 格式化文件大小。
function sizeLabel(size: number) { return size >= 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(2)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`; }
// 显示适用于当前资源的尺寸和时长。
function metadata(file: ResourceFile) { return [file.width && file.height ? `${file.width} × ${file.height}` : '', file.durationMs != null ? `${(file.durationMs / 1000).toLocaleString('zh-CN', { maximumFractionDigits: 3 })} 秒` : ''].filter(Boolean).join(' · '); }
// 格式化资源上传时间。
function uploadedAt(value: string) { return new Date(value).toLocaleString('zh-CN', { hour12: false }); }
watch(() => props.refreshKey, () => { void reload(); }, { immediate: true });
</script>

<template>
  <section class="resource-center">
    <el-card shadow="never">
      <AdminSearchBar :loading="loading" @search="reload(true)" @reset="reset">
        <el-form-item label="资源类型"><el-select v-model="type" placeholder="全部类型" @change="reload(true)"><el-option label="全部类型" value="" /><el-option label="图片" value="image" /><el-option label="视频" value="video" /><el-option label="音频" value="audio" /></el-select></el-form-item>
        <el-form-item label="文件名称"><el-input v-model="keyword" clearable maxlength="100" placeholder="搜索文件名称" /></el-form-item>
        <el-form-item label="标签"><el-input v-model="tag" clearable maxlength="20" placeholder="输入完整标签" /></el-form-item>
        
      </AdminSearchBar>
      <AdminToolbar><AdminButton type="primary" :icon="Plus" @click="openUpload">上传素材</AdminButton></AdminToolbar>
      <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon class="resource-error" />
      <div v-loading="loading" class="resource-content">
        <div v-if="rows.length" class="resource-grid admin-card-grid">
          <article v-for="file in rows" :key="file.id" class="resource-card">
            <div class="resource-preview">
              <el-image v-if="file.mimeType.startsWith('image/')" :src="resourceUrl(file.path, domain)" fit="contain" :preview-src-list="[resourceUrl(file.path, domain)]" preview-teleported loading="lazy" />
              <video v-else-if="file.mimeType.startsWith('video/')" :src="resourceUrl(file.path, domain)" :poster="file.posterPath?resourceUrl(file.posterPath,domain):undefined" controls preload="none" playsinline />
              <audio v-else :src="resourceUrl(file.path, domain)" controls preload="none" />
              <span class="resource-kind">{{ file.mimeType.startsWith('image/') ? '图片' : file.mimeType.startsWith('video/') ? '视频' : '音频' }}</span>
            </div>
            <div class="resource-info"><strong class="resource-name" :title="file.name">{{ file.name }}</strong><div class="resource-meta" :title="mediaBytesLabel(file.size)">{{ sizeLabel(file.size) }}<template v-if="metadata(file)"> · {{ metadata(file) }}</template></div>
              <div class="resource-tags"><el-tag v-for="label in file.tags" :key="label" size="small" effect="plain">{{ label }}</el-tag><span v-if="!file.tags.length" class="untagged">未添加标签</span></div>
              <div class="resource-bottom"><time>{{ uploadedAt(file.createdAt) }}</time><AdminActions v-if="!file.privateChat"><AdminButton link type="primary" :icon="PriceTag" :disabled="!!deleting" @click="edit(file)">标签</AdminButton><AdminButton link type="danger" :icon="Delete" :loading="deleting===file.id" :disabled="!!deleting&&deleting!==file.id" @click="removeFile(file)">删除</AdminButton></AdminActions></div>
            </div>
          </article>
        </div>
        <el-empty v-else-if="!loading" :description="error ? '资源加载失败，请重试' : '暂无符合条件的资源'" />
      </div>
      <AdminPagination v-model:current-page="page" v-model:page-size="pageSize" variant="cards" :total="total" :layout="mobile ? 'prev, pager, next' : 'total, sizes, prev, pager, next'" :disabled="loading" @current-change="reload()" @size-change="reload(true)" />
    </el-card>
    <el-drawer v-model="uploadOpen" title="上传资源" :size="mobile ? '100%' : 'min(760px, 100vw)'" :close-on-click-modal="false" :before-close="closeUpload" :close-on-press-escape="!uploading&&!committing" :show-close="!uploading&&!committing" destroy-on-close>
      <el-alert v-if="uploadError" :title="uploadError" type="error" :closable="false" class="resource-error" />
      <AdminMediaUpload draft :library="false" v-model="uploaded" mode="all" :limit="20" :disabled="committing" @busy="uploadBusy" />
      <template #footer><AdminButton type="primary" :disabled="uploading" :loading="committing" @click="commitUpload">完成</AdminButton></template>
    </el-drawer>
    <el-dialog :model-value="!!editing" title="编辑标签" :width="mobile ? 'calc(100% - 32px)' : '460px'" :close-on-click-modal="!saving" :close-on-press-escape="!saving" :show-close="!saving" @update:model-value="closeTags">
      <p class="tag-filename">{{ editing?.name }}</p><el-alert v-if="tagError" :title="tagError" type="error" :closable="false" class="resource-error" />
      <el-select v-model="editTags" aria-label="资源标签" multiple filterable allow-create default-first-option :reserve-keyword="false" :multiple-limit="10" :disabled="saving" placeholder="输入标签后按回车添加" style="width:100%"><el-option v-for="option in tagOptions" :key="option" :label="option" :value="option" /></el-select>
      <p class="tag-hint">最多 10 个标签，每个不超过 20 字</p><template #footer><AdminButton :disabled="saving" @click="editing=null">取消</AdminButton><AdminButton type="primary" :loading="saving" @click="saveTags">保存</AdminButton></template>
    </el-dialog>
  </section>
</template>

<style scoped>
.resource-content{min-height:260px}.resource-grid{display:grid;gap:18px}.resource-card{border:1px solid var(--el-border-color-lighter);border-radius:10px;overflow:hidden;min-width:0}.resource-preview{height:180px;background:var(--el-fill-color-light);display:flex;align-items:center;justify-content:center;position:relative}.resource-preview :is(.el-image,video){width:100%;height:100%;object-fit:contain}.resource-preview audio{width:calc(100% - 24px)}.resource-kind{position:absolute;top:10px;left:10px;background:var(--el-bg-color);border-radius:4px;padding:3px 7px;font-size:11px;color:var(--el-text-color-secondary);pointer-events:none}.resource-info{padding:14px}.resource-name{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:14px}.resource-meta{color:var(--el-text-color-secondary);font-size:12px;margin-top:8px}.resource-tags{display:flex;flex-wrap:wrap;gap:6px;min-height:24px;margin:12px 0}.untagged{color:var(--el-text-color-placeholder);font-size:12px}.resource-bottom{display:flex;align-items:center;justify-content:space-between;gap:8px}.resource-bottom{flex-wrap:wrap}.resource-bottom time{color:var(--el-text-color-secondary);font-size:11px}.resource-error{margin-bottom:16px}.tag-filename{overflow-wrap:anywhere;color:var(--el-text-color-secondary)}.tag-hint{font-size:12px;color:var(--el-text-color-secondary)}

</style>
