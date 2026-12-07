import { createRouter, createWebHashHistory } from "vue-router";
import { auth } from "./prototype/auth";

export const router = createRouter({
  // Hash 路由可直接用于静态托管和后续 Capacitor 容器。
  history: createWebHashHistory(),
  routes: [
    {
      path: "/login",
      component: () => import("./views/auth/LoginView.vue"),
    },
    {
      path: "/account/profile",
      component: () => import("./views/account/ProfileView.vue"),
    },
    {
      path: "/register",
      component: () => import("./views/account/ProfileView.vue"),
    },
    {
      path: "/rankings",
      component: () => import("./views/rankings/RankingsView.vue"),
    },
    {
      path: "/",
      component: () => import("./views/discovery/DiscoverView.vue"),
    },
    {
      path: "/chat/:id?",
      component: () => import("./views/chat/ChatView.vue"),
    },
    {
      path: "/collection",
      component: () => import("./views/collection/CollectionView.vue"),
    },
    {
      path: "/market",
      component: () => import("./views/market/MarketView.vue"),
    },
    {
      path: "/account",
      component: () => import("./views/account/AccountView.vue"),
    },
    {
      path: "/check-in",
      component: () => import("./views/check-in/CheckInView.vue"),
    },
    {
      path: "/prototype/membership-config",
      component: () => import("./views/membership/MembershipConfigView.vue"),
    },
    { path: "/framework", component: () => import("./views/framework/HomeView.vue") },
    { path: "/status", component: () => import("./views/framework/StatusView.vue") },
    { path: "/:pathMatch(.*)*", redirect: "/" },
  ],
  // 从聊天进入相册时定位到账户选项卡，其他页面切换回到顶部。
  scrollBehavior(to, from) {
    if (to.path === "/account") {
      if (to.query.tab === "album" && from.path !== to.path) {
        return { el: "#account-content-tabs", top: 80 };
      }
      if (from.path === to.path) return false;
    }
    return { top: 0 };
  },
});

// 原型退出后限制业务页面访问，真实鉴权仍需后端实现。
router.beforeEach((to) => {
  if (!auth.signedIn && !["/login", "/register"].includes(to.path))
    return "/login";
});
