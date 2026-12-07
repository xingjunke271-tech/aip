<script setup lang="ts">
import {computed,onUnmounted,reactive,ref} from 'vue';
import {ElMessage} from 'element-plus';
import type {UserFeedback,AdminFeedbackDetail,AdminFeedbackHandleResult,FeedbackDiagnostics} from '@aip/contracts';
import {adminRequest} from '../../api/admin-api';
import {adminDate} from '../../utils/admin-format';
import {useAdminPagedList} from '../../composables/useAdminPagedList';
import AdminSearchBar from '../../components/admin/AdminSearchBar.vue';
import AdminTable from '../../components/admin/AdminTable.vue';
import AdminPagination from '../../components/admin/AdminPagination.vue';
import AdminButton from '../../components/admin/AdminButton.vue';
const props=defineProps<{permissions:string[];refreshKey:number;mobile:boolean}>();
const canWrite=computed(()=>props.permissions.includes('feedback.write'));const filters=reactive({keyword:'',status:'',category:''});
const {rows,total,page,pageSize,loading,error,summary,reload}=useAdminPagedList<UserFeedback>('/feedback',filters,()=>props.refreshKey);
const statuses=[{value:'pending',label:'待处理'},{value:'processing',label:'处理中'},{value:'resolved',label:'已解决'},{value:'closed',label:'已关闭'}] as const;
const categories=[{value:'bug',label:'功能异常'},{value:'account',label:'账号问题'},{value:'billing',label:'消费问题'},{value:'suggestion',label:'建议'},{value:'other',label:'其他'}];
const opened=ref(false);const detail=ref<AdminFeedbackDetail|null>(null);const saving=ref(false);const form=reactive({status:'processing' as UserFeedback['status'],reply:'',note:''});let detailSequence=0;
const canReply=computed(()=>detail.value?.status==='pending'||detail.value?.status==='processing');
const deviceLabels = { desktop: '电脑', tablet: '平板', mobile: '手机' };
const attachmentUrls = computed(() => {
  const feedback = detail.value;
  return feedback?.attachments.map(image => '/api/admin/v1/feedback/' + feedback.id + '/attachments/' + image.id) ?? [];
});
// 从 User-Agent 提取常用浏览器和版本，未识别时保留原始信息供排查。
function browserLabel(userAgent?: string) {
  const browsers = [
    ['Edge', /Edg(?:A|iOS)?\/([\d.]+)/],
    ['Firefox', /(?:Firefox|FxiOS)\/([\d.]+)/],
    ['Opera', /OPR\/([\d.]+)/],
    ['三星浏览器', /SamsungBrowser\/([\d.]+)/],
    ['Chrome', /(?:Chrome|CriOS)\/([\d.]+)/],
    ['Safari', /Version\/([\d.]+).*Safari\//],
  ] as const;
  for (const [name, pattern] of browsers) {
    const version = userAgent?.match(pattern)?.[1];
    if (version) return name + ' ' + version;
  }
  return '—';
}
// 格式化屏幕和窗口尺寸。
function displaySize(size?: FeedbackDiagnostics['screen']) {
  return size ? size.width + ' × ' + size.height : '—';
}
// 返回反馈状态的中文名称。
function statusName(value:string|null){return statuses.find(item=>item.value===value)?.label??'—';}
// 返回不同处理状态的统一标签颜色。
function statusType(value:UserFeedback['status']){return value==='resolved'?'success':value==='processing'?'warning':'info';}
// 清空查询和状态筛选并返回第一页。
function reset(){filters.keyword='';filters.status='';filters.category='';void reload(true);}
// 通过统计卡筛选对应状态。
function selectStatus(value:string){filters.status=filters.status===value?'':value;void reload(true);}
// 加载反馈原文及最近处理记录，不读取用户聊天正文。
async function open(row:UserFeedback){const sequence=++detailSequence;try{const result=await adminRequest<{data:AdminFeedbackDetail}>('/feedback/'+row.id);if(sequence!==detailSequence)return;detail.value=result.data;Object.assign(form,{status:result.data.status,reply:'',note:''});opened.value=true;}catch(e){if(sequence===detailSequence)ElMessage.error(e instanceof Error?e.message:'反馈加载失败');}}
// 保存处理状态、用户回复和内部备注，冲突时保留输入供核对。
async function save(){
  const current=detail.value;
  if(saving.value||!current)return;
  if(form.status===current.status&&!form.reply.trim()&&!form.note.trim()){
    ElMessage.warning('请修改状态、填写回复或内部备注');
    return;
  }
  saving.value=true;
  try{
    const {data}=await adminRequest<{data:AdminFeedbackHandleResult}>('/feedback/'+current.id+'/handle',{
      version:current.version,...form,reply:canReply.value?form.reply:'',
    });
    rows.value=rows.value.map(row=>row.id===data.id?{...row,...data}:row);
    opened.value=false;
    ElMessage.success('反馈处理已保存');
    await reload();
  }catch(e){ElMessage.error(e instanceof Error?e.message:'保存失败');}
  finally{saving.value=false;}
}
onUnmounted(()=>{detailSequence++;});
</script>
<template>
  <div class="feedback-summary"><button v-for="item in statuses" :key="item.value" :class="{active:filters.status===item.value}" @click="selectStatus(item.value)"><span>{{item.label}}</span><strong>{{summary[item.value]??0}}</strong></button></div>
  <el-card shadow="never"><el-alert v-if="error" :title="error" type="error" :closable="false" class="page-alert" />
    <AdminSearchBar :loading="loading" @search="reload(true)" @reset="reset"><el-form-item label="关键词"><el-input v-model="filters.keyword" placeholder="标题、用户或反馈 ID" maxlength="100" clearable /></el-form-item><el-form-item label="状态"><el-select v-model="filters.status"><el-option label="全部" value="" /><el-option v-for="item in statuses" :key="item.value" :label="item.label" :value="item.value" /></el-select></el-form-item><el-form-item label="类型"><el-select v-model="filters.category"><el-option label="全部" value="" /><el-option v-for="item in categories" :key="item.value" :label="item.label" :value="item.value" /></el-select></el-form-item></AdminSearchBar>
    <AdminTable :data="rows" :loading="loading" empty-text="暂无反馈"><el-table-column prop="title" label="反馈标题" min-width="220" show-overflow-tooltip /><el-table-column label="用户" min-width="170"><template #default="{row}">{{row.nickname||'—'}}<small class="feedback-muted">{{row.email||row.userId||'—'}}</small></template></el-table-column><el-table-column label="类型" width="110"><template #default="{row}">{{categories.find(item=>item.value===row.category)?.label||'其他'}}</template></el-table-column><el-table-column label="状态" width="100"><template #default="{row}"><el-tag :type="statusType(row.status)">{{statusName(row.status)}}</el-tag></template></el-table-column><el-table-column label="处理人" min-width="110"><template #default="{row}">{{row.handlerName||'—'}}</template></el-table-column><el-table-column label="提交时间" min-width="170"><template #default="{row}">{{adminDate(row.createdAt)}}</template></el-table-column><el-table-column label="操作" width="90" :fixed="mobile?false:'right'"><template #default="{row}"><AdminButton link type="primary" @click="open(row)">{{canWrite?'处理':'查看'}}</AdminButton></template></el-table-column></AdminTable>
    <AdminPagination v-model:current-page="page" v-model:page-size="pageSize" :total="total" :disabled="loading" @current-change="reload()" @size-change="reload(true)" />
  </el-card>
  <el-drawer v-model="opened" title="反馈详情" :size="mobile?'100%':'min(760px,100vw)'" :close-on-click-modal="!canWrite && !saving" :show-close="!saving" :close-on-press-escape="!saving" destroy-on-close>
    <template v-if="detail"><h3 class="feedback-title">{{detail.title}}</h3><el-descriptions :column="mobile?1:2" border><el-descriptions-item label="用户">{{detail.nickname||'—'}}</el-descriptions-item><el-descriptions-item label="邮箱">{{detail.email||'—'}}</el-descriptions-item><el-descriptions-item label="类型">{{categories.find(item=>item.value===detail?.category)?.label||'其他'}}</el-descriptions-item><el-descriptions-item label="状态"><el-tag :type="statusType(detail.status)">{{statusName(detail.status)}}</el-tag></el-descriptions-item><el-descriptions-item label="联系方式">{{detail.contact||'—'}}</el-descriptions-item><el-descriptions-item label="提交时间">{{adminDate(detail.createdAt)}}</el-descriptions-item></el-descriptions><p class="feedback-content">{{detail.content}}</p>
    <div v-if="attachmentUrls.length" class="feedback-attachments">
      <el-image v-for="(url,index) in attachmentUrls" :key="url" :src="url" :alt="'反馈截图 '+(index+1)"
        :preview-src-list="attachmentUrls" :initial-index="index" preview-teleported fit="contain" />
    </div>
    <template v-if="detail.diagnostics || detail.submittedIp">
      <h4>提交环境</h4>
      <el-descriptions :column="mobile?1:2" border class="feedback-diagnostics">
        <el-descriptions-item label="IP 地址">{{detail.submittedIp||'—'}}</el-descriptions-item>
        <el-descriptions-item label="浏览器">{{browserLabel(detail.diagnostics?.userAgent)}}</el-descriptions-item>
        <el-descriptions-item label="设备">{{detail.diagnostics?.device?deviceLabels[detail.diagnostics.device]:'—'}}</el-descriptions-item>
        <el-descriptions-item label="系统平台">{{detail.diagnostics?.platform||'—'}}</el-descriptions-item>
        <el-descriptions-item label="屏幕尺寸">{{displaySize(detail.diagnostics?.screen)}}</el-descriptions-item>
        <el-descriptions-item label="窗口尺寸">{{displaySize(detail.diagnostics?.viewport)}}</el-descriptions-item>
        <el-descriptions-item label="浏览器语言">{{detail.diagnostics?.language||'—'}}</el-descriptions-item>
        <el-descriptions-item label="时区">{{detail.diagnostics?.timezone||'—'}}</el-descriptions-item>
        <el-descriptions-item label="像素比">{{detail.diagnostics?.pixelRatio??'—'}}</el-descriptions-item>
        <el-descriptions-item label="User-Agent" :span="mobile?1:2">{{detail.diagnostics?.userAgent||'—'}}</el-descriptions-item>
      </el-descriptions>
    </template>
    <template v-if="detail.entries.length">
      <h4>反馈沟通与处理记录</h4>
      <el-timeline>
        <el-timeline-item v-for="entry in detail.entries" :key="entry.id" :timestamp="adminDate(entry.createdAt)">
          <strong v-if="entry.kind==='user'">{{detail.nickname||'用户'}} · 用户留言</strong>
          <strong v-else>{{entry.adminName||'管理员'}} · {{entry.kind==='reply'?'处理回复':entry.kind==='note'?'内部备注':'状态更新'}}</strong>
          <p class="feedback-entry">{{entry.kind==='status'?statusName(entry.status):entry.content}}</p>
        </el-timeline-item>
      </el-timeline>
    </template>
    <el-form v-if="canWrite" :model="form" :disabled="saving" label-position="top" class="feedback-handle"><el-form-item label="处理状态" required><el-select v-model="form.status"><el-option v-for="item in statuses" :key="item.value" :label="item.label" :value="item.value" /></el-select></el-form-item><el-form-item v-if="canReply" label="处理回复"><el-input v-model="form.reply" type="textarea" :rows="4" maxlength="4000" show-word-limit placeholder="回复用户的问题，标记已解决时须有处理回复" /></el-form-item><el-form-item label="内部备注"><el-input v-model="form.note" type="textarea" :rows="3" maxlength="2000" show-word-limit placeholder="仅后台人员可见" /></el-form-item></el-form></template>
    <template #footer><AdminButton :disabled="saving" @click="opened=false">关闭</AdminButton><AdminButton v-if="canWrite" type="primary" :loading="saving" @click="save">保存处理</AdminButton></template>
  </el-drawer>
</template>
<style scoped>
.feedback-attachments{display:flex;flex-wrap:wrap;gap:10px}
.feedback-attachments .el-image{width:96px;height:96px;border-radius:8px;border:1px solid var(--el-border-color-lighter);background:var(--el-fill-color-light)}
.feedback-diagnostics{overflow-wrap:anywhere;word-break:break-word}
</style>
<style scoped>.feedback-summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin-bottom:20px}.feedback-summary button{display:flex;align-items:center;justify-content:space-between;padding:18px;border:1px solid var(--el-border-color-lighter);border-radius:10px;background:#fff;color:var(--el-text-color-secondary);cursor:pointer}.feedback-summary button.active{border-color:var(--el-color-primary);background:var(--el-color-primary-light-9)}.feedback-summary strong{font-size:24px;color:var(--el-text-color-primary)}.feedback-muted{display:block;font-size:12px;color:var(--el-text-color-secondary);margin-top:6px}.feedback-title{margin:0 0 20px;font-size:17px}.feedback-content{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.8;padding:16px;background:var(--el-fill-color-light);border-radius:8px;margin:20px 0 28px}.feedback-entry{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.8;margin:8px 0}.feedback-handle{border-top:1px solid var(--el-border-color-lighter);padding-top:24px;margin-top:24px}@media(max-width:767px){.feedback-summary{gap:8px}.feedback-summary button{flex-direction:column;gap:10px;padding:12px 4px;font-size:12px}}</style>
