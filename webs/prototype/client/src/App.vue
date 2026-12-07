<script setup lang="ts">
import UserAvatar from "./components/UserAvatar.vue";
import { computed, onMounted, onBeforeUnmount, watch } from "vue";
import { useRoute } from "vue-router";
import UiIcon from "@client/components/UiIcon.vue";
import PrototypeDialogs from "./components/PrototypeDialogs.vue";
import {
  account,
  currentMembership,
  openDialog,
  toast,
  refreshDailyEntitlements,
} from "./prototype/state";
const route = useRoute();
const authPage = computed(() => ["/login", "/register"].includes(route.path));
const navItems = [
  { path: "/", label: "发现", caption: "每一次心动的开始", icon: "compass" },
  {
    path: "/rankings",
    label: "排行榜",
    caption: "发现大家的心动",
    icon: "trophy",
  },
  { path: "/chat", label: "对话", caption: "总有一句话想对你说", icon: "chat" },
  {
    path: "/market",
    label: "角色市场",
    caption: "心动的新篇章",
    icon: "store",
  },
  {
    path: "/account",
    label: "个人中心",
    caption: "你的小小宇宙",
    icon: "user",
  },
];
const current = computed(() =>
  route.path === "/collection"
    ? { label: "我的角色", caption: "属于你的特别" }
    : route.path === "/register"
      ? { label: "注册", caption: "开启心动日常" }
      : route.path === "/check-in"
        ? { label: "每日签到", caption: "每天靠近一点" }
        : route.path === "/prototype/membership-config"
          ? { label: "会员权益配置", caption: "管理会员权益" }
          : (navItems.find((n) =>
              n.path === "/"
                ? route.path === "/"
                : route.path.startsWith(n.path),
            ) ?? navItems[0]!),
);
const inChat = computed(() => route.path.startsWith("/chat"));
// 判断当前导航项是否选中。
function isActive(path: string) {
  if (path === "/account" && ["/check-in", "/collection"].includes(route.path))
    return true;
  return path === "/" ? route.path === "/" : route.path.startsWith(path);
}
let dayTimer: ReturnType<typeof setInterval>;
// 在页面回到前台时检查账号日界线。
function syncDay() {
  refreshDailyEntitlements();
}
onMounted(() => {
  syncDay();
  dayTimer = setInterval(syncDay, 60_000);
  document.addEventListener("visibilitychange", syncDay);
});
watch(() => route.path, syncDay);
onBeforeUnmount(() => {
  clearInterval(dayTimer);
  document.removeEventListener("visibilitychange", syncDay);
});
</script>
<template>
  <div v-if="authPage" class="auth-shell">
    <header class="auth-header">
      <span class="orbit-logo">a<span>i</span></span
      ><strong>aip</strong><span class="muted">让心动成为日常</span>
    </header>
    <main><RouterView :key="route.path" /></main>
  </div>
  <div
    v-else
    class="app-shell"
    :class="{
      'chat-route': inChat,
      'conversation-open': inChat && !!route.params.id,
    }"
  >
    <aside class="app-sidebar">
      <RouterLink to="/" class="brand" aria-label="AIP 首页"
        ><span class="orbit-logo">a<span>i</span></span>
        <div>
          aip<span class="brand-tagline">让心动成为日常</span>
        </div></RouterLink
      >
      <div class="nav-section-label">你的心动宇宙</div>
      <nav class="desktop-nav" aria-label="主导航">
        <RouterLink
          v-for="item in navItems"
          :key="item.path"
          :to="item.path"
          :class="{ active: isActive(item.path) }"
          ><UiIcon :name="item.icon" :size="21" /><span>{{ item.label }}</span
          ><i v-if="item.path === '/chat'" class="nav-dot"
        /></RouterLink>
      </nav>
      <div class="sidebar-bottom">
        <button class="sidebar-membership" @click="openDialog('membership')">
          <span
            ><UiIcon name="crown" :size="20" /> AIP
            {{ currentMembership?.name ?? "PLUS" }}</span
          >
          <p>让陪伴，更进一步</p>
          <div>对比会员权益 <UiIcon name="arrow" :size="15" /></div></button
        ><button class="sidebar-help" @click="openDialog('feedback')">
          <UiIcon name="chat" :size="16" /> 反馈与建议
          <UiIcon name="arrow" :size="14" />
        </button>
        <p class="sidebar-fineprint">
          AI 虚拟陪伴 · 18+<br /><span>在这里，认真感受每一个此刻。</span>
        </p>
      </div>
    </aside>
    <div class="app-main">
      <header class="topbar">
        <div class="breadcrumb">
          <span>{{ current.label }}</span
          ><i>/</i><span>{{ current.caption }}</span>
        </div>
        <RouterLink to="/" class="mobile-brand"
          ><span class="orbit-logo">a<span>i</span></span
          ><strong>aip</strong></RouterLink
        >
        <div class="topbar-actions">
          <RouterLink
            to="/account"
            class="balance-pill"
            :title="`星币余额 ${account.coins}，查看钱包`"
            ><UiIcon name="diamond" :size="17" /><strong>{{
              account.coins.toLocaleString()
            }}</strong
            ><span class="balance-plus">+</span></RouterLink
          ><RouterLink to="/account" aria-label="个人中心"
            ><UserAvatar
          /></RouterLink>
        </div>
      </header>
      <main id="main-content"><RouterView /></main>
    </div>
    <nav class="mobile-nav" aria-label="移动端导航">
      <RouterLink
        v-for="item in navItems"
        :key="item.path"
        :to="item.path"
        :class="{ active: isActive(item.path) }"
        ><UiIcon :name="item.icon" :size="21" /><span>{{
          item.path === "/rankings"
            ? "心动排行榜"
            : item.label === "个人中心"
              ? "我的"
              : item.label
        }}</span></RouterLink
      >
    </nav>
    <Transition name="toast"
      ><div v-if="toast" class="toast-message" role="status">
        <UiIcon name="check" :size="18" />{{ toast }}
      </div></Transition
    >
    <PrototypeDialogs />
  </div>
</template>

<style scoped>
.auth-shell {
  min-height: 100dvh;
  background: radial-gradient(ellipse at 20% 0%, #39263e 0, transparent 55%);
}
.auth-header {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 24px 32px;
}
.auth-header strong {
  font-size: 25px;
}
.auth-header .muted {
  font-size: 12px;
  margin-left: auto;
}
.auth-shell main {
  padding: 16px 0 40px;
}
@media (max-width: 600px) {
  .auth-header {
    padding: 20px;
  }
  .auth-shell main {
    padding-top: 0;
  }
}
</style>
