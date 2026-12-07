<script setup lang="ts">
import AdminToolbar from '../../components/admin/AdminToolbar.vue';
import AdminPagination from '../../components/admin/AdminPagination.vue';
import AdminActions from '../../components/admin/AdminActions.vue';
import AdminSearchBar from '../../components/admin/AdminSearchBar.vue';
import AdminTable from '../../components/admin/AdminTable.vue';
import AdminButton from '../../components/admin/AdminButton.vue';
import { computed, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox, type FormInstance, type FormRules } from 'element-plus';
import { Plus, Picture } from '@element-plus/icons-vue';
import { adminRequest, getAppConfig, resourceUrl } from '../../api/admin-api';
import type { MediaMetadata, CharacterTranslations } from '@aip/contracts';
import characterOptions from '@aip/contracts/character-options.json';
import AdminMediaUpload, { type MediaFile } from '../../components/AdminMediaUpload.vue';
import CharacterTextGenerator from './CharacterTextGenerator.vue';
import TranslationManagement from './TranslationManagement.vue';

const props = defineProps<{ permissions: string[]; refreshKey: number; mobile: boolean }>();
type CharacterStatistics = { favorites: number; chatStarts: number };
type CharacterResource = MediaMetadata & { id: string; path: string; posterPath?:string|null; mimeType: string };
type Character = { hasDraft:boolean;resources: CharacterResource[]; id: string; name: string; gender: '男' | '女'; age: number; occupation: string; signature:string;translations:CharacterTranslations|null; countryRegion: string | null; description: string; tags: string[]; coverFileId: string | null; photoReferenceFileId:string|null; media: { fileId: string; kind: 'image' | 'video' }[]; voiceFileId: string | null; voiceReferenceText: string; sortOrder: number; version: number; status: 'draft' | 'published' | 'offline'; publishedAt: string | null; updatedAt: string; statistics: CharacterStatistics };
// 格式化角色收藏和开聊次数。
function formatStatistic(value: number) { return value.toLocaleString('zh-CN'); }
const canWrite = computed(() => props.permissions.includes('character.write'));
const canUpload = computed(() => props.permissions.includes('file.upload'));
const rows = ref<Character[]>([]);
const resourceDomain = ref('');
// 拼接角色已授权素材的资源地址。
function characterFileUrl(character: Character, id: string | null) {
  const file = character.resources.find(file => file.id === id);
  return file ? resourceUrl(file.path, resourceDomain.value) : '';
}
// 将角色素材转换为上传组件的展示数据。
function characterMedia(character: Character, id: string, name: string): MediaFile {
  const file = character.resources.find(file => file.id === id);
  return { ...file, id, name, mimeType: file?.mimeType ?? 'image/png', url: characterFileUrl(character, id),posterUrl:file?.posterPath?resourceUrl(file.posterPath,resourceDomain.value):undefined };
}
const filter = reactive({ keyword: '', gender: '', status: '', page: 1, pageSize: 20, total: 0 });
const loading = ref(false);
const saving = ref(false);
const uploadState = reactive({ cover: false, reference: false, voice: false });
const uploading = computed(() => uploadState.cover || uploadState.reference || uploadState.voice);
const coverFiles = ref<MediaFile[]>([]);
const referenceFiles = ref<MediaFile[]>([]);
const existingMedia = ref<Character['media']>([]);
const voiceFiles = ref<MediaFile[]>([]);
const error = ref('');
const formError = ref('');
const editing = ref(false);
const editedId = ref<string | null>(null);
const editedVersion = ref(1);
const formRef = ref<FormInstance>();
const empty = () => ({ name: '', gender: '女' as '男' | '女', age: 22, occupation: '',signature:'',translations:null as CharacterTranslations|null, countryRegion: null as string | null, description: '', tags: [] as string[], sortOrder: 0, voiceReferenceText: '' });
const form = reactive(empty());
const translatedCount=computed(()=>{
  const value=form.translations;
  if(!value||value.source.occupation!==form.occupation.trim()||value.source.signature!==form.signature.trim()||value.source.description!==form.description.trim())return 0;
  return (['zh-TW','en','ja','ko'] as const).filter(language=>{
    const text=value.locales[language];
    return !!text?.occupation.trim()&&!!text.signature.trim()&&!!text.description?.trim();
  }).length;
});
const statusNames: Record<string, string> = { draft: '草稿', published: '已上架', offline: '已下架' };
const rules: FormRules = Object.fromEntries(['name', 'occupation', 'description'].map((key) => [key, [{ required: true, whitespace: true, message: '请填写此项', trigger: 'blur' }]]));
let loadSequence = 0;
// 查询分页角色列表，忽略较早请求的迟到结果。
async function reload(reset = false) {
  if (reset) filter.page = 1;
  const initial=loadSequence===0;const sequence = ++loadSequence;
  loading.value = true; error.value = '';
  try {
    const query = new URLSearchParams({ keyword: filter.keyword, status: filter.status, gender: filter.gender, page: String(filter.page), pageSize: String(filter.pageSize) });
    const [result, config] = await Promise.all([adminRequest<{ data: Character[]; pagination: { total: number } }>(`/characters?${query}`), getAppConfig()]);
    resourceDomain.value = config.resourceDomain;
    if (sequence === loadSequence) { rows.value = result.data; filter.total = result.pagination.total; }
  } catch (e) { if (sequence === loadSequence){if(initial)error.value=(e as Error).message;else ElMessage.error((e as Error).message);} }
  finally { if (sequence === loadSequence) loading.value = false; }
}
// 清空角色筛选并回到第一页。
async function reset() { filter.keyword = ''; filter.status = ''; filter.gender = ''; await reload(true); }
// 加载完整角色草稿后打开编辑，列表接口不携带人设正文。
async function edit(character?: Character) {
  formError.value = ''; error.value = '';
  if (!character) { editedId.value = null; editedVersion.value = 1; Object.assign(form, empty()); coverFiles.value = []; referenceFiles.value = []; existingMedia.value = []; voiceFiles.value = []; editing.value = true; return; }
  loading.value = true;
  try {
    const { data } = await adminRequest<{ data: Character }>(`/characters/${character.id}`);
    editedId.value = data.id; editedVersion.value = data.version;
    Object.assign(form, { name: data.name, gender: data.gender ?? '女', age: data.age ?? 22, occupation: data.occupation,signature:data.signature??'',translations:data.translations??null, countryRegion: data.countryRegion, description: data.description, tags: [...data.tags], sortOrder: data.sortOrder, voiceReferenceText: data.voiceReferenceText });
    existingMedia.value = data.media;
    coverFiles.value = data.coverFileId ? [characterMedia(data,data.coverFileId,'角色封面')] : [];
    referenceFiles.value = data.photoReferenceFileId ? [characterMedia(data,data.photoReferenceFileId,'生成形象参考图')] : [];
    voiceFiles.value = data.voiceFileId ? [characterMedia(data, data.voiceFileId, '音色样本')] : [];
    editing.value = true;
  } catch (e) { ElMessage.error((e as Error).message); } finally { loading.value = false; }
}
// 保存草稿，不自动替换线上发布快照。
async function save() {
  if (saving.value || uploading.value) return;
  if (!await formRef.value?.validate().catch(() => false)) return;
  saving.value = true; formError.value = '';
  try {
    const payload = { ...form, tags: [...new Set(form.tags.map((tag) => tag.trim()).filter(Boolean))], coverFileId: coverFiles.value[0]?.id ?? null, photoReferenceFileId: referenceFiles.value[0]?.id ?? null, media: existingMedia.value, voiceFileId: voiceFiles.value[0]?.id ?? null };
    await adminRequest(editedId.value ? `/characters/${editedId.value}` : '/characters', editedId.value ? { ...payload, version: editedVersion.value } : payload);
    editing.value = false; ElMessage.success('草稿已保存'); await reload();
  } catch (e) { ElMessage.error((e as Error).message); } finally { saving.value = false; }
}
// 确认后发布最新草稿或下架，使用版本校验防止覆盖他人修改。
async function changeStatus(character: Character, action: 'publish' | 'offline') {
  try { await ElMessageBox.confirm(action === 'publish' ? `确认发布“${character.name}”的最新草稿？` : `确认下架“${character.name}”？`, action === 'publish' ? '发布角色' : '下架角色', { type: 'warning', confirmButtonText: '确认', cancelButtonText: '取消' }); } catch { return; }
  loading.value = true; error.value = '';
  try { await adminRequest(`/characters/${character.id}/${action}`, { version: character.version }); ElMessage.success(action === 'publish' ? '角色已发布' : '角色已下架'); await reload(); }
  catch (e) { ElMessage.error((e as Error).message); loading.value = false; }
}
watch(() => props.refreshKey, () => { void reload(); }, { immediate: true });
</script>

<template>
  <div class="character-management">
    <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon class="page-alert" />
    <el-card shadow="never">
      <AdminSearchBar :loading="loading" @search="reload(true)" @reset="reset">
        <el-form-item label="角色名称"><el-input v-model="filter.keyword" placeholder="输入角色名称" clearable maxlength="80" /></el-form-item>
        <el-form-item label="性别"><el-select v-model="filter.gender" placeholder="全部"><el-option label="全部" value="" /><el-option label="男" value="男" /><el-option label="女" value="女" /></el-select></el-form-item>
        <el-form-item label="状态"><el-select v-model="filter.status" placeholder="全部"><el-option label="全部" value="" /><el-option v-for="(name,code) in statusNames" :key="code" :label="name" :value="code" /></el-select></el-form-item>
        
      </AdminSearchBar>
      <AdminToolbar><AdminButton v-if="canWrite" type="primary" :icon="Plus" :disabled="loading" @click="edit()">新增角色</AdminButton><template #aside>编辑后需发布才更新上架内容</template></AdminToolbar>
      <AdminTable :data="rows" :loading="loading" row-key="id" empty-text="暂无角色，先创建一位吧">
        <el-table-column label="封面" width="85"><template #default="{row}"><el-image v-if="row.coverFileId" :src="characterFileUrl(row, row.coverFileId)" class="character-thumb" fit="contain"><template #error><el-icon><Picture /></el-icon></template></el-image><div v-else class="character-thumb placeholder"><el-icon><Picture /></el-icon></div></template></el-table-column>
        <el-table-column prop="name" label="角色名称" min-width="140" /><el-table-column label="性别 / 年龄" width="110"><template #default="{row}">{{ row.gender ?? '未填写' }} / {{ row.age ?? '—' }}</template></el-table-column><el-table-column prop="occupation" label="职业" min-width="150" />
        <el-table-column label="状态" width="100"><template #default="{row}"><el-tag :type="row.status === 'published' ? 'success' : 'info'">{{ statusNames[row.status] }}</el-tag></template></el-table-column><el-table-column prop="sortOrder" label="排序" width="80" />
        <el-table-column label="互动统计" width="145"><template #default="{row}"><div class="list-statistic">收藏次数 <strong>{{ formatStatistic(row.statistics.favorites) }}</strong></div><div class="list-statistic">开聊次数 <strong>{{ formatStatistic(row.statistics.chatStarts) }}</strong></div></template></el-table-column>

        <el-table-column label="操作" :width="canWrite ? 210 : 90" :fixed="props.mobile ? false : 'right'"><template #default="{row}"><AdminActions><AdminButton type="primary" link :disabled="loading" @click="edit(row)">{{ canWrite ? '编辑' : '查看' }}</AdminButton><template v-if="canWrite"><AdminButton v-if="row.status!=='published'||row.hasDraft" type="primary" link :disabled="loading" @click="changeStatus(row,'publish')">{{ row.status === 'published' ? '发布更新' : '上架' }}</AdminButton><AdminButton v-if="row.status === 'published'" type="danger" link :disabled="loading" @click="changeStatus(row,'offline')">下架</AdminButton></template></AdminActions></template></el-table-column>
      </AdminTable>
      <AdminPagination v-model:current-page="filter.page" v-model:page-size="filter.pageSize" :total="filter.total" layout="total, prev, pager, next" :disabled="loading" @current-change="reload()" @size-change="reload(true)" />
    </el-card>
    <el-drawer v-model="editing" class="character-editor" :title="editedId ? (canWrite ? '编辑角色' : '角色详情') : '新增角色'" :size="props.mobile ? '100%' : 'min(800px, 100vw)'" :close-on-click-modal="!canWrite && !saving && !uploading" :close-on-press-escape="!saving && !uploading" :show-close="!saving && !uploading" destroy-on-close>
      <el-alert v-if="formError" :title="formError" type="error" :closable="false" class="page-alert" />

      <el-form ref="formRef" :model="form" :rules="rules" :scroll-to-error="true" :scroll-into-view-options="{ block: 'center', behavior: 'smooth' }" label-width="90px" :disabled="saving || !canWrite">
        <section aria-labelledby="character-basic-heading">
          <h3 id="character-basic-heading" class="editor-section-title">基本资料</h3>
          <div class="character-form-grid"><el-form-item label="名称" prop="name"><el-input v-model="form.name" maxlength="40" /></el-form-item><el-form-item label="性别"><el-radio-group v-model="form.gender"><el-radio value="女">女</el-radio><el-radio value="男">男</el-radio></el-radio-group></el-form-item><el-form-item label="年龄"><el-input-number v-model="form.age" :min="18" :max="100" /></el-form-item><el-form-item label="职业" prop="occupation"><el-input v-model="form.occupation" maxlength="80" /></el-form-item></div>
          <div class="character-form-grid"><el-form-item label="国家／地区"><el-select v-model="form.countryRegion" placeholder="未设置" clearable :value-on-clear="null"><el-option v-for="item in characterOptions.countryRegions" :key="item.value" :label="item.label" :value="item.value" /></el-select></el-form-item></div>
          <el-form-item label="角色签名" prop="signature">
            <el-input v-model="form.signature" type="textarea" :rows="2" maxlength="200" show-word-limit placeholder="一句话展现角色个性，将展示在客户端角色资料中" />
            <div v-if="canWrite && permissions.includes('ai.manage')" class="setting-actions">
              <CharacterTextGenerator :description="form.description" :current="form.signature" @apply="form.signature=$event" />
            </div>
          </el-form-item>
          <el-form-item label="角色设定" prop="description">
            <el-input v-model="form.description" type="textarea" :rows="8" maxlength="16000" show-word-limit placeholder="统一填写角色背景、性格、兴趣、表达习惯与边界" />
            <div v-if="canWrite && permissions.includes('ai.manage')" class="setting-actions">
              <CharacterTextGenerator :character="{name:form.name,gender:form.gender,age:form.age,occupation:form.occupation,countryRegion:form.countryRegion}" :current="form.description" @apply="form.description=$event" />
            </div>
          </el-form-item>
          <el-form-item label="排序"><el-input-number v-model="form.sortOrder" :min="0" :max="999999" /><span class="field-note muted">越小越靠前</span></el-form-item><el-form-item label="角色译文"><TranslationManagement v-if="canWrite && permissions.includes('ai.manage')" v-model="form.translations" :occupation="form.occupation" :signature="form.signature" :description="form.description" /><el-tag class="translation-completion" :type="translatedCount===4?'success':'info'" size="small">{{translatedCount===4?'已完成':'待完善 · '+translatedCount+'/4'}}</el-tag></el-form-item>
        </section>
        <section aria-labelledby="character-media-heading" class="editor-section">
          <h3 id="character-media-heading" class="editor-section-title">角色图片</h3>
          <div class="character-image-slots">
            <div><h4>角色封面</h4>
              <AdminMediaUpload v-model="coverFiles" mode="image" aspect-ratio="3:4" :limit="1" hint="推荐 3:4，最大 2 MB" :disabled="saving || !canWrite || !canUpload" @busy="uploadState.cover = $event" />
            </div>
            <div><h4>生成形象参考图</h4>
              <AdminMediaUpload v-model="referenceFiles" mode="image" aspect-ratio="3:4" :limit="1" png-only class="character-cutout" hint="透明背景的角色 PNG，最大 2 MB" :disabled="saving || !canWrite || !canUpload" @busy="uploadState.reference = $event" />
            </div>
          </div>
          <p v-if="canWrite && !canUpload" class="muted">需要文件上传权限才能添加图片</p>
        </section>
        <section aria-labelledby="character-voice-heading" class="editor-section">
          <h3 id="character-voice-heading" class="editor-section-title">角色音色</h3>
          <AdminMediaUpload v-model="voiceFiles" mode="audio" :limit="1" :disabled="saving || !canWrite || !canUpload" @busy="uploadState.voice = $event" />
          <el-form-item label="参考文本" class="cover-select"><el-input v-model="form.voiceReferenceText" type="textarea" :rows="4" maxlength="2000" show-word-limit placeholder="可选，填写音色样本中的台词" /></el-form-item>
        </section>
      </el-form>
      <template #footer><AdminButton :disabled="saving || uploading" @click="editing = false">关闭</AdminButton><AdminButton v-if="canWrite" type="primary" :loading="saving" :disabled="uploading" @click="save">保存草稿</AdminButton></template>
    </el-drawer>
  </div>
</template>

<style scoped>


.character-thumb { width:42px; height:56px; border-radius:5px; }
.placeholder { display:flex; align-items:center; justify-content:center; color:#afb6c2; background:#f5f6f8; }
.character-image-slots { display:flex; flex-wrap:wrap; gap:12px 32px; }
.character-image-slots h4 { margin:0 0 8px; font-size:14px; font-weight:500; }
.character-cutout :deep(.media-item) { background:repeating-conic-gradient(#eee 0 25%, white 0 50%) 0 0 / 16px 16px; }
.cover-select { margin-top:20px; }
.character-form-grid { display:grid; grid-template-columns:1fr 1fr; }
.translation-completion{margin-left:12px}
.setting-actions{width:100%;margin-top:8px}
.field-note { margin-left:12px; font-size:12px; }
.character-editor :deep(.el-drawer__header) { margin-bottom:0; padding:20px 24px; border-bottom:1px solid var(--el-border-color-lighter); }
.character-editor :deep(.el-drawer__body) { min-height:0; overflow-y:auto; padding:24px; overscroll-behavior:contain; }
.character-editor :deep(.el-drawer__footer) { padding:16px 24px max(16px, env(safe-area-inset-bottom)); border-top:1px solid var(--el-border-color-lighter); }
.editor-section-title { margin:0 0 20px; font-size:15px; color:var(--el-text-color-primary); }
.editor-section { margin-top:28px; padding-top:24px; border-top:1px solid var(--el-border-color-lighter); }




.list-statistic { font-size:12px; color:var(--el-text-color-secondary); }.list-statistic strong { color:var(--el-text-color-primary); font-weight:500; }
@media(max-width:767px) { .character-form-grid { grid-template-columns:1fr; } }
@media(max-width:767px) { .character-editor :deep(.el-drawer__body) { padding:20px 16px; } }
</style>
