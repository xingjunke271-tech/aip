import {createRouter,createWebHistory} from 'vue-router';
import {hasAdminTicket} from '../state/session';
export const adminPages=[
  {id:'overview',path:'/overview',title:'工作台',permission:''},
  {id:'admins',path:'/admins',title:'管理员',permission:'admin.read'},
  {id:'roles',path:'/roles',title:'角色与权限',permission:'role.read'},
  {id:'files',path:'/materials',title:'素材库',permission:'file.upload'},
  {id:'characters',path:'/characters',title:'角色管理',permission:'character.read'},
  {id:'assets',path:'/assets',title:'道具管理',permission:'asset.read'},
  {id:'photo-settings',path:'/photo-settings',title:'拍照配置',permission:'asset.read'},
  {id:'recharge',path:'/recharge',title:'充值套餐',permission:'commerce.read'},
  {id:'membership',path:'/membership',title:'会员套餐',permission:'commerce.read'},
  {id:'membership-benefits',path:'/membership-benefits',title:'会员权益',permission:'commerce.read'},
  {id:'orders',path:'/orders',title:'订单管理',permission:'commerce.orders'},
  {id:'models',path:'/models',title:'模型配置',permission:'ai.manage'},
  {id:'tasks',path:'/tasks',title:'任务队列',permission:'ai.manage'},
  {id:'users',path:'/users',title:'用户管理',permission:'user.read'},
  {id:'feedback',path:'/feedback',title:'反馈处理',permission:'feedback.read'},
  {id:'audit',path:'/audit',title:'操作审计',permission:'audit.read'},
] as const;
export type AdminPageId=typeof adminPages[number]['id'];
// 共用后台外壳，路由元数据决定当前业务页面，切换时复用外壳和会话状态。
const adminView=()=>import('../App.vue');
export const router=createRouter({history:createWebHistory(import.meta.env.BASE_URL),routes:[
  {path:'/',redirect:'/overview'},
  {path:'/login',name:'login',component:adminView},
  ...adminPages.map(page=>({path:page.path,name:page.id,component:adminView,meta:{page:page.id,permission:page.permission}})),
  {path:'/:pathMatch(.*)*',redirect:'/overview'},
]});
// 无会话提示时先进入登录页，不为页面导航额外请求当前身份。
router.beforeEach(to=>!hasAdminTicket()&&to.name!=='login'?{name:'login',query:{redirect:to.fullPath},replace:true}:true);
// 只允许回到后台已注册的内部页面，拒绝外部地址及未知跳转目标。
export function loginDestination(value:unknown):string{
  if(typeof value!=='string'||!value.startsWith('/')||value.startsWith('//')||value.includes('\\'))return '/overview';
  const target=router.resolve(value);return target.meta.page?target.fullPath:'/overview';
}
