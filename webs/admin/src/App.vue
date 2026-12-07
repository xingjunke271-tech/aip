<script setup lang="ts">
import UserManagement from './views/users/UserManagement.vue';
import AssetManagement from './views/assets/AssetManagement.vue';
import ChatPhotoSettings from './views/characters/ChatPhotoSettings.vue';
import CommercePackages from './views/commerce/CommercePackages.vue';
import MembershipBenefits from './views/commerce/MembershipBenefits.vue';
import CommerceOrders from './views/commerce/CommerceOrders.vue';
import FeedbackManagement from './views/feedback/FeedbackManagement.vue';
import AdminPageBoundary from './components/admin/AdminPageBoundary.vue';
import AdminPagination from './components/admin/AdminPagination.vue';
import AdminActions from './components/admin/AdminActions.vue';
import AdminSearchBar from './components/admin/AdminSearchBar.vue';
import AdminTable from './components/admin/AdminTable.vue';
import AdminButton from './components/admin/AdminButton.vue';
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox, type FormInstance, type FormRules } from 'element-plus';
import { Menu as MenuIcon, Close, ArrowDown, Refresh, UserFilled, User, Lock, Right } from '@element-plus/icons-vue';
import { adminRequest } from './api/admin-api';
import { useRoute } from 'vue-router';
import { router, adminPages, loginDestination } from './router/admin-router';
import ResourceCenter from './views/resources/ResourceCenter.vue';
import { hasAdminTicket, clearAdminTicket } from './state/session';
import AdminNavigation from './components/AdminNavigation.vue';
import CharacterManagement from './views/characters/CharacterManagement.vue';
import ModelConfiguration from './views/ai/ModelConfiguration.vue';
import TaskQueue from './views/ai/TaskQueue.vue';
const route=useRoute();

type Admin = { id: string; displayName: string; superAdmin: boolean; permissions: string[] };
type Role = { id: string; code: string; name: string; permissions: string[] };
type User = { id: string; username: string; display_name: string; status: string; role_ids: string[] };
type Audit = { id: string; admin_user_id: string; username: string | null; display_name: string | null; action: string; target_id: string; created_at: string };
const adminFilter = reactive({ keyword: '', status: '', page: 1, pageSize: 20, total: 0 });
const auditFilter = reactive({ operator: '', action: '', page: 1, pageSize: 20, total: 0 });
const auditLogs = ref<Audit[]>([]);
const actionLabels: Record<string, string> = { 'admin.create': '新增管理员', 'admin.update': '修改管理员', 'role.create': '新增角色', 'role.update': '修改角色权限', 'role.delete': '删除角色', 'character.create': '创建业务角色', 'character.update': '编辑业务角色', 'character.publish': '发布业务角色', 'character.offline': '下架业务角色', 'character.greetings.update': '修改全局开场白','user.profile.update':'修改用户资料','user.ban':'封禁用户','user.unban':'解封用户','feedback.handle':'处理用户反馈', 'asset.catalog.create': '新增礼物', 'asset.catalog.update': '修改道具' };
actionLabels['commerce.user.recharge']='后台星币充值';
actionLabels['commerce.user.membership']='后台开通会员';
// 查询管理员列表，搜索条件变更时回到第一页。
async function searchAdmins(reset = false) { if (reset) adminFilter.page = 1; await navigate('admins'); }
// 查询按操作者与动作筛选的操作审计。
async function searchAudit(reset = false) { if (reset) auditFilter.page = 1; await navigate('audit'); }
// 确认删除未分配的自定义角色，由服务端处理并发与权限保护。
async function deleteRole(role: Role) {
  if (busy.value) return;
  try { await ElMessageBox.confirm(`确认删除角色“${role.name}”？`, '删除角色', { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' }); } catch { return; }
  busy.value = true; error.value = '';
  try { await adminRequest(`/roles/${role.id}/delete`, {}); ElMessage.success('角色已删除'); await navigate('roles'); }
  catch (e) { ElMessage.error((e as Error).message); } finally { busy.value = false; }
}
const current = ref<Admin | null>(null);
const loading = ref(true);
const busy = ref(false);
const error = ref('');
const page=computed(()=>String(router.currentRoute.value.meta.page??'overview'));
let navigationSequence=0;
const characterRefreshKey = ref(0);
const mobileMenuOpen = ref(false);
const mobileViewport = window.matchMedia('(max-width: 767px)');
const isMobile = ref(mobileViewport.matches);
// 切回电脑宽度时关闭全屏菜单，恢复页面滚动。
function syncMenuViewport() { isMobile.value = mobileViewport.matches; if (!isMobile.value) mobileMenuOpen.value = false; }
const credentials = reactive({ username: '', password: '' });
const needsSetup = ref(false);
const loginFormRef = ref<FormInstance>();
const adminFormRef = ref<FormInstance>();
const roleFormRef = ref<FormInstance>();
const loginRules: FormRules = { username: [{ required: true, message: '请输入账号', trigger: 'blur' }], password: [{ required: true, message: '请输入密码', trigger: 'blur' }] };
const adminRules = computed<FormRules>(() => ({
  username: [{ required: true, message: '请输入账号', trigger: 'blur' }, { pattern: /^[a-zA-Z0-9_@.-]{3,80}$/, message: '3–80 位字母、数字或 _ @ . -', trigger: 'blur' }],
  displayName: [{ required: true, whitespace: true, message: '请输入姓名', trigger: 'blur' }],
  password: [{ required: !editingAdminId.value, min: 6, max: 128, message: '密码长度为 6–128 位', trigger: 'blur' }],
}));
const roleRules: FormRules = { name: [{ required: true, whitespace: true, message: '请输入角色名称', trigger: 'blur' }], code: [{ required: true, pattern: /^[a-z][a-z0-9_]{1,39}$/, message: '2–40 位小写字母、数字或下划线，以字母开头', trigger: 'blur' }] };
const roles = ref<Role[]>([]);
const admins = ref<User[]>([]);
const permissionList = ref<{ code: string; name: string }[]>([]);
const roleForm = reactive({ code: '', name: '', permissions: [] as string[] });
const creating = ref(false);
const editingRoleId = ref<string | null>(null);
const editingAdminId = ref<string | null>(null);
const adminFormOpen = ref(false);
const roleOptions = ref<{ id: string; name: string; code: string; assignable: boolean }[]>([]);
const adminForm = reactive({ username: '', displayName: '', password: '', status: 'active', roleIds: [] as string[] });
// 打开管理员新增或编辑表单，角色分配与账号信息一并保存。
function editAdmin(user?: User) {
  editingAdminId.value = user?.id ?? null;
  Object.assign(adminForm, { username: user?.username ?? '', displayName: user?.display_name ?? '', password: '', status: user?.status ?? 'active', roleIds: [...(user?.role_ids ?? [])] });
  adminFormOpen.value = true; error.value = '';
}
// 保存管理员信息，编辑时不提交或更改密码。
async function saveAdmin() {
  if (busy.value) return;
  if (!await adminFormRef.value?.validate().catch(() => false)) return;
  busy.value = true; error.value = '';
  try {
    const { password, ...fields } = adminForm;
    await adminRequest(editingAdminId.value ? `/admins/${editingAdminId.value}` : '/admins', editingAdminId.value ? fields : { ...fields, password });
    adminForm.password = ''; adminFormOpen.value = false;
    ElMessage.success('管理员已保存');
    await navigate('admins');
  } catch (e) { ElMessage.error((e as Error).message); } finally { busy.value = false; }
}
// 确认后切换管理员启用状态，保留已有角色分配。
async function toggleAdmin(user: User) {
  if (busy.value) return;
  try { await ElMessageBox.confirm(`确认${user.status === 'active' ? '停用' : '启用'} ${user.display_name}？`, '管理员状态', { confirmButtonText: '确认', cancelButtonText: '取消', type: 'warning' }); } catch { return; }
  busy.value = true; error.value = '';
  try {
    await adminRequest(`/admins/${user.id}`, { username: user.username, displayName: user.display_name, status: user.status === 'active' ? 'disabled' : 'active', roleIds: user.role_ids });
    ElMessage.success(user.status === 'active' ? '管理员已停用' : '管理员已启用');
    await navigate('admins');
  } catch (e) { ElMessage.error((e as Error).message); } finally { busy.value = false; }
}
// 将已有角色权限复制到编辑表单，标识保持稳定。
function editRole(role?: Role) {
  editingRoleId.value = role?.id ?? null;
  Object.assign(roleForm, { code: role?.code ?? '', name: role?.name ?? '', permissions: [...(role?.permissions ?? [])] });
  creating.value = true; error.value = '';
}
const resourceRefreshKey = ref(0);
const userServiceRefreshKey=ref(0);
const commerceRefreshKey=ref(0);
const menu=computed(()=>adminPages.filter(item=>!item.permission||current.value?.superAdmin||current.value?.permissions.includes(item.permission)));
// 重置当前列表筛选并重新查询第一页。
async function resetFilters() {
  if (page.value === 'admins') { adminFilter.keyword = ''; adminFilter.status = ''; await searchAdmins(true); }
  else if (page.value === 'audit') { auditFilter.operator = ''; auditFilter.action = ''; await searchAudit(true); }
}
// 清理失效的后台身份，返回独立登录页面。
function expire(){
  clearIdentity();
  if(route.name!=='login')void router.replace({name:'login',query:{redirect:route.fullPath}});
}
// 清除本地身份和编辑状态，使迟到的页面加载结果失效。
function clearIdentity(){sessionUnavailable.value=false;navigationSequence++;mobileMenuOpen.value=false;clearAdminTicket();current.value=null;roles.value=[];admins.value=[];creating.value=false;adminFormOpen.value=false;adminForm.password='';auditLogs.value=[];roleOptions.value=[];busy.value=false;}
const sessionUnavailable=ref(false);
// 加载当前登录身份，不复用客户端会话。
async function restore(){
  loading.value=true;sessionUnavailable.value=false;error.value='';
  if(!hasAdminTicket()){
    expire();
    try{await checkSetup();}catch{error.value='暂时无法连接后台，请稍后刷新';}
    loading.value=false;return;
  }
  try{current.value=(await adminRequest<{data:Admin}>('/auth/me')).data;}
  catch(e){
    if(hasAdminTicket()){sessionUnavailable.value=true;error.value=e instanceof Error?e.message:'暂时无法连接后台，请稍后重试';}
    else {expire();try{await checkSetup();}catch{error.value='暂时无法连接后台，请稍后刷新';}}
  }
  finally{loading.value=false;}
  if(current.value){
    if(route.name==='login')await router.replace(loginDestination(route.query.redirect));
    else if(!canVisit(page.value))await router.replace({name:'overview'});
    else await loadPage(page.value);
  }
}
// 无会话时仅查询首次初始化状态，不请求当前身份。
async function checkSetup() {
  needsSetup.value = (await adminRequest<{ data: { needsSetup: boolean } }>('/auth/setup-status')).data.needsSetup;
  if (needsSetup.value) credentials.username = 'admin';
}
// 登录管理后台并清除密码输入。
async function login() {
  if (busy.value) return;
  if (!await loginFormRef.value?.validate().catch(() => false)) return;
  busy.value = true; error.value = '';
  try {
    if (needsSetup.value) {
      if (credentials.password.length < 6 || credentials.password.length > 128) throw new Error('请输入 6–128 位密码');
      await adminRequest('/auth/setup', { password: credentials.password });
      needsSetup.value = false;
      credentials.username = 'admin';
    }
    await adminRequest('/auth/login', credentials); await restore();
  }
  catch (e) {
    ElMessage.error((e as Error).message);
    if (needsSetup.value) await checkSetup().catch(() => undefined);
  }
  finally { busy.value = false; credentials.password = ''; }
}
// 撤销后台会话后退出登录。
async function logout() {
  try { await adminRequest('/auth/logout', {}); clearIdentity(); await router.replace({name:'login'}); } catch (e) { ElMessage.error((e as Error).message); }
}
// 判断已登录管理员是否有权访问当前页面，接口仍独立执行服务端鉴权。
function canVisit(id:string){return menu.value.some(item=>item.id===id);}
// 菜单切换使用 History 导航；重复点击当前页时只刷新数据，不增加历史记录。
async function navigate(id:string){
  mobileMenuOpen.value=false;
  if(!current.value||!canVisit(id))return;
  const target=adminPages.find(item=>item.id===id);if(!target)return;
  if(page.value===id&&route.name!=='login')await loadPage(id,true);else await router.push({name:target.id});
}
// 从模型配置进入对应分类的任务页，分类写入 URL 便于刷新恢复。
async function openTasks(){await router.push({name:'tasks'});}
// 加载当前路由的数据，只接受最新导航的结果，避免返回顺序覆盖其他页面。
async function loadPage(id:string,notify=false){
  if(!current.value||!canVisit(id))return;
  const sequence=++navigationSequence;
  if(['characters','assets','photo-settings'].includes(id))characterRefreshKey.value++;
  if(id==='files')resourceRefreshKey.value++;
  if(['users','feedback'].includes(id))userServiceRefreshKey.value++;
  if(['recharge','membership','membership-benefits','orders'].includes(id))commerceRefreshKey.value++;
  error.value='';creating.value=false;adminFormOpen.value=false;adminForm.password='';busy.value=true;
  try{
    if(id==='roles'){
      const result=await adminRequest<{data:Role[];permissions:typeof permissionList.value}>('/roles');
      if(sequence!==navigationSequence)return;roles.value=result.data;permissionList.value=result.permissions;
    }
    if(id==='admins'){
      const query=new URLSearchParams({keyword:adminFilter.keyword,status:adminFilter.status,page:String(adminFilter.page),pageSize:String(adminFilter.pageSize)});
      const [result,options]=await Promise.all([adminRequest<{data:User[];pagination:{total:number}}>('/admins?'+query),adminRequest<{data:typeof roleOptions.value}>('/role-options')]);
      if(sequence!==navigationSequence)return;admins.value=result.data;adminFilter.total=result.pagination.total;roleOptions.value=options.data;
    }
    if(id==='audit'){
      const query=new URLSearchParams({operator:auditFilter.operator,action:auditFilter.action,page:String(auditFilter.page),pageSize:String(auditFilter.pageSize)});
      const result=await adminRequest<{data:Audit[];pagination:{total:number}}>('/audit-logs?'+query);
      if(sequence!==navigationSequence)return;auditLogs.value=result.data;auditFilter.total=result.pagination.total;
    }
  }catch(e){if(sequence===navigationSequence){const message=e instanceof Error?e.message:'页面加载失败';if(notify)ElMessage.error(message);else error.value=message;}}
  finally{if(sequence===navigationSequence)busy.value=false;}
}
// 浏览器前进后退与菜单导航共用同一加载流程。
watch(()=>router.currentRoute.value.name,()=>{mobileMenuOpen.value=false;if(current.value&&route.name!=='login')void loadPage(page.value);});
// 已恢复身份后按页面权限拦截导航；登录回跳同样受此规则约束。
const removeRouteGuard=router.beforeEach(to=>{
  if(!hasAdminTicket()){if(current.value)clearIdentity();return true;}
  if(!current.value)return true;
  if(to.name==='login')return loginDestination(to.query.redirect);
  return to.meta.page&&!canVisit(String(to.meta.page))?{name:'overview',replace:true}:true;
});
// 提交可配置权限的自定义后台角色。
async function saveRole() {
  if (busy.value) return;
  if (!await roleFormRef.value?.validate().catch(() => false)) return;
  busy.value = true; error.value = '';
  try {
    await adminRequest(editingRoleId.value ? `/roles/${editingRoleId.value}` : '/roles', editingRoleId.value ? { name: roleForm.name, permissions: roleForm.permissions } : roleForm);
    ElMessage.success('角色权限已保存');
    roleForm.code = ''; roleForm.name = ''; roleForm.permissions = []; await navigate('roles');
  }
  catch (e) { ElMessage.error((e as Error).message); } finally { busy.value = false; }
}
onMounted(() => { window.addEventListener('admin-session-expired', expire); mobileViewport.addEventListener('change', syncMenuViewport); void restore(); });
onUnmounted(() => { window.removeEventListener('admin-session-expired', expire); mobileViewport.removeEventListener('change', syncMenuViewport);navigationSequence++;removeRouteGuard(); });
</script>
<template>
  <div v-if="loading" class="loading"><el-skeleton :rows="5" animated /></div>
  <main v-else-if="sessionUnavailable" class="login-page">
    <el-card class="login-card" shadow="never">
      <div class="login-brand">AIP 管理中心</div>
      <div class="login-heading"><h1>暂时无法连接后台</h1><p>登录状态已保留，请稍后重试。</p></div>
      <el-alert :title="error" type="error" :closable="false" show-icon />
      <AdminButton type="primary" class="login-submit" @click="restore">重新连接</AdminButton>
    </el-card>
  </main>
  <main v-else-if="!current||route.name==='login'" class="login-page">
    <el-card class="login-card" shadow="never">
      <div class="login-brand"><span class="login-logo">ai<span>p</span></span><span>AIP 管理中心</span></div>
      <div class="login-heading"><h1>{{ needsSetup ? '创建管理员' : '欢迎回来' }}</h1><p>{{ needsSetup ? '设置管理员账号密码，开始管理平台' : '登录管理账号，进入工作台' }}</p></div>
      <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon />
      <el-form ref="loginFormRef" :model="credentials" :rules="loginRules" label-position="top" @submit.prevent="login">
        <el-form-item label="账号" prop="username"><el-input v-model="credentials.username" :disabled="needsSetup || busy" placeholder="请输入账号" :prefix-icon="User" maxlength="80" autocomplete="username" size="large" /></el-form-item>
        <el-form-item label="密码" prop="password"><el-input v-model="credentials.password" :disabled="busy" :prefix-icon="Lock" maxlength="128" type="password" show-password :autocomplete="needsSetup ? 'new-password' : 'current-password'" :placeholder="needsSetup ? '6–128 位密码' : '请输入密码'" size="large" /></el-form-item>
        <AdminButton type="primary" native-type="submit" :loading="busy" size="large" class="login-submit">{{ needsSetup ? '创建管理员' : '登录' }}<el-icon class="login-arrow"><Right /></el-icon></AdminButton>
      </el-form>
    </el-card>
    <footer class="login-footer">AIP 管理中心</footer>
  </main>
  <el-container v-else-if="canVisit(page)" class="shell">
    <el-aside width="220px" class="sidebar" tabindex="0" aria-label="侧栏导航">
      <div class="sidebar-brand">AIP 管理中心</div>
      <AdminNavigation :menu="menu" :page="page" @navigate="navigate" />
      <footer>让心动成为日常</footer>
    </el-aside>
    <el-container class="workspace"><el-header class="topbar">
      <div class="location-pill">当前位置：<span>{{ menu.find((item) => item.id === page)?.title }}</span></div>
      <div class="header-actions"><AdminButton class="header-refresh" :icon="Refresh" aria-label="刷新当前页面" :disabled="busy" @click="navigate(page)" />
        <el-dropdown trigger="click" @command="logout"><button class="account-menu"><el-avatar :size="26" :icon="UserFilled" /><span>{{ current.displayName }}</span><el-icon><ArrowDown /></el-icon></button><template #dropdown><el-dropdown-menu><el-dropdown-item command="logout">退出登录</el-dropdown-item></el-dropdown-menu></template></el-dropdown>
      </div>
    </el-header>
      <el-main class="main" tabindex="0" aria-label="页面内容"><AdminPageBoundary :key="page"><el-alert v-if="error" :title="error" type="error" :closable="false" show-icon class="page-alert" />
        <template v-if="page === 'overview'"><p class="eyebrow">WORKSPACE</p><h1>管理工作台</h1><p class="muted">管理团队账号，按职责分配权限。</p><div class="cards"><el-card v-for="item in menu.filter((item) => item.id !== 'overview')" :key="item.id" shadow="hover"><h2>{{ item.title }}</h2><p class="muted">{{ item.id === 'admins' ? '维护团队账号与角色分配' : item.id === 'files' ? '管理图片、视频、音频与资源标签' : item.id === 'audit' ? '查看后台账号和权限变更记录' : item.id === 'characters' ? '维护角色资料、人设和发布状态' : item.id === 'assets' ? '维护礼物、心动券价格与启停状态' : item.id === 'photo-settings' ? '维护拍照预设和照片消耗的心动券' : item.id === 'users' ? '查看客户端用户资料，维护账号状态' : item.id === 'feedback' ? '跟进反馈、回复与处理记录' : item.id === 'recharge' ? '维护星币充值套餐' : item.id === 'membership' ? '维护月卡、季卡和年卡价格' : item.id === 'membership-benefits' ? '配置每日聊天额度与普通用户固定模型' : item.id === 'orders' ? '查询充值与会员订单' : '维护自定义角色与操作权限' }}</p><AdminButton type="primary" link @click="navigate(item.id)">进入管理 →</AdminButton></el-card></div></template>
        <template v-else-if="page === 'admins'">
          <div class="heading"><div><h1>管理员</h1><p class="muted">后台账号与客户端用户独立管理。</p></div><AdminButton v-if="current.permissions.includes('admin.write')" type="primary" @click="editAdmin()">新增管理员</AdminButton></div>
          <el-card shadow="never"><AdminSearchBar :loading="busy" @search="searchAdmins(true)" @reset="resetFilters"><el-form-item label="账号 / 姓名"><el-input v-model="adminFilter.keyword" clearable maxlength="80" placeholder="输入关键词" /></el-form-item><el-form-item label="状态"><el-select v-model="adminFilter.status" placeholder="全部"><el-option label="全部" value="" /><el-option label="启用" value="active" /><el-option label="停用" value="disabled" /></el-select></el-form-item></AdminSearchBar><AdminTable :loading="busy" :data="admins" row-key="id" empty-text="暂无管理员">
            <el-table-column prop="username" label="账号" min-width="170" /><el-table-column prop="display_name" label="姓名" min-width="130" />
            <el-table-column label="状态" width="100"><template #default="{ row }"><el-tag :type="row.status === 'active' ? 'success' : 'info'" effect="light">{{ row.status === 'active' ? '启用' : '停用' }}</el-tag></template></el-table-column>
            <el-table-column label="角色" min-width="220"><template #default="{ row }"><el-space wrap><el-tag v-for="id in row.role_ids" :key="id">{{ roleOptions.find((role) => role.id === id)?.name ?? '未知角色' }}</el-tag></el-space><span v-if="!row.role_ids?.length" class="muted">未分配角色</span></template></el-table-column>
            <el-table-column v-if="current.permissions.includes('admin.write')" label="操作" :width="isMobile ? 140 : 220" fixed="right"><template #default="{ row }"><AdminActions><AdminButton link type="primary" @click="editAdmin(row)">编辑 / 分配角色</AdminButton><AdminButton link :type="row.status === 'active' ? 'danger' : 'success'" :disabled="busy || row.id === current.id" @click="toggleAdmin(row)">{{ row.status === 'active' ? '停用' : '启用' }}</AdminButton></AdminActions></template></el-table-column>
          </AdminTable><AdminPagination v-model:current-page="adminFilter.page" v-model:page-size="adminFilter.pageSize" :total="adminFilter.total" layout="total, prev, pager, next" :disabled="busy" @current-change="searchAdmins()" @size-change="searchAdmins(true)" /></el-card>
        </template>
        <template v-else-if="page === 'roles'">
          <div class="heading"><div><h1>角色与权限</h1><p class="muted">按职责配置权限，支持自定义角色。</p></div><AdminButton v-if="current.permissions.includes('role.write')" type="primary" @click="editRole()">新建角色</AdminButton></div>
          <el-card shadow="never"><AdminTable :loading="busy" :data="roles" row-key="id" empty-text="暂无角色"><el-table-column prop="name" label="名称" min-width="140" /><el-table-column prop="code" label="标识" min-width="150" /><el-table-column label="操作权限" min-width="320"><template #default="{ row }"><el-space wrap><el-tag v-for="code in row.permissions" :key="code" size="small">{{ permissionList.find((p) => p.code === code)?.name ?? code }}</el-tag></el-space></template></el-table-column><el-table-column v-if="current.permissions.includes('role.write')" label="操作" :width="isMobile ? 130 : 180" fixed="right"><template #default="{ row }"><AdminActions><AdminButton v-if="row.code !== 'super_admin'" type="primary" link @click="editRole(row)">编辑权限</AdminButton><el-text v-else type="info">全权限</el-text><AdminButton v-if="!['super_admin', 'operations', 'support'].includes(row.code)" link type="danger" :disabled="busy" @click="deleteRole(row)">删除</AdminButton></AdminActions></template></el-table-column></AdminTable></el-card>
        </template>
        <ResourceCenter v-else-if="page === 'files'" :refresh-key="resourceRefreshKey" :mobile="isMobile" />
        <template v-else-if="page === 'audit'"><el-card shadow="never">
          <AdminSearchBar :loading="busy" @search="searchAudit(true)" @reset="resetFilters"><el-form-item label="操作者"><el-input v-model="auditFilter.operator" clearable maxlength="80" placeholder="账号或姓名" /></el-form-item><el-form-item label="操作"><el-select v-model="auditFilter.action" placeholder="全部"><el-option label="全部" value="" /><el-option v-for="(label,code) in actionLabels" :key="code" :label="label" :value="code" /></el-select></el-form-item></AdminSearchBar>
          <AdminTable :data="auditLogs" :loading="busy" row-key="id" empty-text="暂无操作记录"><el-table-column label="时间" min-width="180"><template #default="{row}">{{ new Date(row.created_at).toLocaleString('zh-CN', { hour12: false }) }}</template></el-table-column><el-table-column label="操作者" min-width="160"><template #default="{row}">{{ row.display_name ?? '已删除管理员' }}<div class="muted">{{ row.username ?? row.admin_user_id }}</div></template></el-table-column><el-table-column label="操作" min-width="150"><template #default="{row}">{{ actionLabels[row.action] ?? row.action }}</template></el-table-column><el-table-column prop="target_id" label="目标标识" min-width="300" show-overflow-tooltip /></AdminTable>
          <AdminPagination v-model:current-page="auditFilter.page" v-model:page-size="auditFilter.pageSize" :total="auditFilter.total" layout="total, prev, pager, next" :disabled="busy" @current-change="searchAudit()" @size-change="searchAudit(true)" />
        </el-card></template>
        <CharacterManagement v-if="page === 'characters'" :permissions="current.permissions" :refresh-key="characterRefreshKey" :mobile="isMobile" />
        <AssetManagement v-if="page === 'assets'" :permissions="current.permissions" :refresh-key="characterRefreshKey" :mobile="isMobile" />
        <ChatPhotoSettings v-if="page === 'photo-settings'" :can-write="current.permissions.includes('asset.write')" :refresh-key="characterRefreshKey" />
        <CommercePackages v-if="page==='recharge' || page==='membership'" :key="page" :kind="page" :permissions="current.permissions" :refresh-key="commerceRefreshKey" :mobile="isMobile" />
        <MembershipBenefits v-if="page==='membership-benefits'" :permissions="current.permissions" :refresh-key="commerceRefreshKey" />
        <CommerceOrders v-if="page==='orders'" :refresh-key="commerceRefreshKey" :mobile="isMobile" />
        <ModelConfiguration v-if="page === 'models'" @tasks="openTasks" />
        <TaskQueue v-if="page === 'tasks'" />
        <UserManagement v-if="page==='users'" :permissions="current.permissions" :refresh-key="userServiceRefreshKey" :mobile="isMobile" />
        <FeedbackManagement v-if="page==='feedback'" :permissions="current.permissions" :refresh-key="userServiceRefreshKey" :mobile="isMobile" />
      </AdminPageBoundary></el-main>
    </el-container>
    <el-dialog v-model="adminFormOpen" :title="editingAdminId ? '编辑管理员' : '新增管理员'" width="560px" align-center :close-on-click-modal="false" :close-on-press-escape="!busy" :show-close="!busy" destroy-on-close @closed="adminForm.password = ''">
      <el-alert v-if="error" :title="error" type="error" :closable="false" class="page-alert" />
      <el-form ref="adminFormRef" :model="adminForm" :rules="adminRules" label-width="90px" :disabled="busy" @submit.prevent="saveAdmin">
        <el-form-item label="账号" prop="username"><el-input v-model="adminForm.username" maxlength="80" autocomplete="off" /></el-form-item>
        <el-form-item label="姓名" prop="displayName"><el-input v-model="adminForm.displayName" maxlength="60" /></el-form-item>
        <el-form-item v-if="!editingAdminId" label="初始密码" prop="password"><el-input v-model="adminForm.password" type="password" show-password maxlength="128" autocomplete="new-password" placeholder="6–128 位" /></el-form-item>
        <el-form-item label="状态"><el-radio-group v-model="adminForm.status"><el-radio value="active">启用</el-radio><el-radio value="disabled" :disabled="editingAdminId === current.id">停用</el-radio></el-radio-group></el-form-item>
        <el-form-item label="分配角色"><el-checkbox-group v-model="adminForm.roleIds"><el-checkbox v-for="role in roleOptions" :key="role.id" :value="role.id" :disabled="!role.assignable">{{ role.name }}</el-checkbox></el-checkbox-group></el-form-item>
      </el-form><template #footer><AdminButton :disabled="busy" @click="adminFormOpen = false">取消</AdminButton><AdminButton type="primary" :loading="busy" @click="saveAdmin">保存</AdminButton></template>
    </el-dialog>
    <el-dialog v-model="creating" :title="editingRoleId ? '编辑角色权限' : '新建角色'" width="600px" align-center :close-on-click-modal="false" :close-on-press-escape="!busy" :show-close="!busy" destroy-on-close>
      <el-alert v-if="error" :title="error" type="error" :closable="false" class="page-alert" />
      <el-form ref="roleFormRef" :model="roleForm" :rules="roleRules" label-width="90px" :disabled="busy" @submit.prevent="saveRole">
        <el-form-item label="角色名称" prop="name"><el-input v-model="roleForm.name" maxlength="60" /></el-form-item><el-form-item label="角色标识" prop="code"><el-input v-model="roleForm.code" :disabled="!!editingRoleId" maxlength="40" placeholder="例如 content_editor" /></el-form-item><el-form-item label="操作权限"><el-checkbox-group v-model="roleForm.permissions" class="permission-grid"><el-checkbox v-for="permission in permissionList" :key="permission.code" :value="permission.code" :disabled="!current.superAdmin && !current.permissions.includes(permission.code)">{{ permission.name }}</el-checkbox></el-checkbox-group></el-form-item>
      </el-form><template #footer><AdminButton :disabled="busy" @click="creating = false">取消</AdminButton><AdminButton type="primary" :loading="busy" @click="saveRole">保存角色</AdminButton></template>
    </el-dialog>
    <button v-if="!mobileMenuOpen" class="mobile-menu-fab" aria-label="展开导航菜单" aria-controls="mobile-navigation" :aria-expanded="mobileMenuOpen" @click="mobileMenuOpen = true"><el-icon><MenuIcon /></el-icon></button>
    <el-drawer v-model="mobileMenuOpen" direction="rtl" size="100%" :with-header="false" :show-close="false" append-to-body class="mobile-nav-drawer" aria-label="导航菜单" destroy-on-close>
      <div id="mobile-navigation" class="mobile-navigation-panel">
        <div class="sidebar-brand">AIP 管理中心</div>
        <AdminNavigation :menu="menu" :page="page" @navigate="navigate" />
        <button class="mobile-menu-fab menu-close-fab" aria-label="收起导航菜单" @click="mobileMenuOpen = false"><el-icon><Close /></el-icon></button>
      </div>
    </el-drawer>
  </el-container>
  <div v-else class="loading"><el-skeleton :rows="5" animated /></div>

</template>
