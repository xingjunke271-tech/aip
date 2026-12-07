import { createRouter, createWebHistory } from 'vue-router';
import { clientAccount, clientProfilePending, restoreClientSession } from '../api/client-api';

import { showClientAuth } from '../state/client-auth-dialog';

const discoveryView = () => import('../views/discovery/DiscoveryView.vue');
const accountView = () => import('../views/account/AccountView.vue');

export const clientRouter = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'discover', component: discoveryView },
    { path: '/search', name: 'search', component: () => import('../views/discovery/CharacterSearchView.vue') },
    { path: '/login', name: 'login', component: discoveryView, meta: { guest: true } },
    { path: '/register', name: 'register', component: discoveryView, meta: { guest: true } },
    { path: '/account', name: 'account', component: accountView, meta: { private: true } },
    { path: '/account/orders', name: 'commerce-orders', component: accountView, meta: { private: true, title: '订单记录' } },
    { path: '/check-in', name: 'check-in', component: () => import('../views/check-in/CheckInView.vue'), meta: { private: true, title: '每日签到' } },
    { path: '/feedback', name: 'feedback', component: () => import('../views/feedback/FeedbackView.vue'), meta: { private: true, title: '问题反馈' } },
    { path: '/feedback/new', name: 'feedback-new', component: () => import('../views/feedback/FeedbackView.vue'), meta: { private: true, title: '提交反馈' } },
    { path: '/feedback/:id', name: 'feedback-detail', component: () => import('../views/feedback/FeedbackView.vue'), meta: { private: true, title: '问题反馈' } },
    { path: '/chat/:id?', name: 'chat', component: () => import('../views/chat/ChatEntryView.vue'), meta: { private: true } },
    { path: '/market', name: 'market', component: () => import('../views/market/MarketView.vue'), meta: { private: true } },
    { path: '/rankings', name: 'rankings', component: () => import('../views/rankings/RankingsView.vue') },
    { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('../views/NotFoundView.vue') },
  ],
  // 从聊天跳入相册时定位到账户内容，普通页面切换复位。
  scrollBehavior(to, from, saved) {
    if(saved)return saved;
    if(to.name==='account'&&to.query.tab==='album'&&from.name==='chat')return {el:'#client-account-tabs',top:72};
    if(to.name==='account'&&to.query.tab==='album'&&from.name==='account')return false;
    return {top:0};
  },
});

// 登录后只能返回当前客户端已注册的受限页面。
export function clientDestination(target: unknown) {
  if (typeof target !== 'string' || !target.startsWith('/') || target.startsWith('//') || target.includes('\\')) return '/';
  const route = clientRouter.resolve(target);
  return route.meta.private ? route.fullPath : '/';
}

clientRouter.beforeEach(async (to, from) => {
  // 将旧版的首页井号链接替换为对应的站内路径。
  if (to.path === '/' && to.hash.startsWith('#/')) {
    const legacy = to.hash.slice(1);
    if (!legacy.startsWith('//') && !legacy.includes('\\')) {
      const target = clientRouter.resolve(legacy);
      if (target.name) return { path: target.path, query: target.query, hash: target.hash, replace: true };
    }
    return { name: 'discover', replace: true };
  }
  if ((to.meta.private || to.meta.guest) && !clientAccount.value) await restoreClientSession();
  if (to.meta.private && !clientAccount.value) {
    showClientAuth('login');
    if (from.name && !from.meta.private && !from.meta.guest) return false;
    return { name: 'discover', replace: true };
  }
  if (to.meta.guest) {
    if (clientAccount.value) return clientProfilePending.value ? '/' : clientDestination(to.query.next);
    showClientAuth(to.name === 'register' ? 'register' : 'login', clientDestination(to.query.next));
    return { name: 'discover', replace: true };
  }
});
