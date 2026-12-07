<script setup lang="ts">
import { clientText as ct } from './locales/client';

import { chatUnread, onFeedbackUpdate } from './api/client-chat-socket';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { clientAccount, restoreClientSession } from './api/client-api';
import { accountOverview, accountRealtime, refreshClientOverview } from './state/client-account-state';
import ClientDialog from './components/ClientDialog.vue';
import ClientToast from './components/ClientToast.vue';
import { showClientToast } from './state/client-toast';
import ClientAuthDialog from './components/ClientAuthDialog.vue';
import CharacterPurchaseRequestDialog from './views/market/CharacterPurchaseRequestDialog.vue';
import { clientPurchaseTarget } from './state/client-purchase-dialog';
import ClientAccountAvatar from './components/ClientAccountAvatar.vue';
import ClientCommercePanel from './components/ClientCommercePanel.vue';
import { showClientCommerce } from './state/client-commerce-dialog';
import { clientAuthDialog, showClientAuth } from './state/client-auth-dialog';
import ClientLogoutDialog from './components/ClientLogoutDialog.vue';
import ClientMembershipTrigger from './components/ClientMembershipTrigger.vue';
import ClientSidebarActions from './components/ClientSidebarActions.vue';
import ClientLanguageDialog from './components/ClientLanguageDialog.vue';
import ClientPasswordDialog from './components/ClientPasswordDialog.vue';
import { clientLanguage, navigationLabel } from './locales/client-language';
import ClientNavigation from './components/ClientNavigation.vue';
import UiIcon from './components/UiIcon.vue';
import { authText as t } from './locales/auth';
import { discoveryText } from './locales/discovery';

const route = useRoute();
const router = useRouter();
const menuOpen = ref(false);
const logoutOpen = ref(false);
const languageOpen = ref(false);
const passwordOpen = ref(false);
const accountMenu = ref<HTMLDetailsElement>();
watch(() => !clientAccount.value && route.meta.private === true, signedOutOnPrivatePage => {
  if (signedOutOnPrivatePage) void router.replace({ name: 'discover' });
});
const stopFeedback=onFeedbackUpdate(event=>{
  if (event.type==='feedback-reply' && (route.name!=='feedback-detail' || route.params.id!==event.feedbackId)) {
    showClientToast(ct('收到新的反馈回复'));
  }
});
const chatOpen = computed(() => route.name === 'chat' && !!route.params.id);
const mobileLayout = window.matchMedia('(max-width: 700px)');
let afterMenuClose: (() => void) | undefined;

// 退场结束后再打开目标页面，避免与登录弹窗同时切换焦点。
function navigateFromMenu() {
  const action = afterMenuClose;
  afterMenuClose = undefined;
  action?.();
}

// 等移动抽屉收起后再执行选择。
function dismissDrawer(action: () => void) {
  afterMenuClose = action;
  menuOpen.value = false;
}

// 保存选择并关闭导航抽屉。
function chooseMenuItem(name: string) {
  dismissDrawer(() => { void router.push({ name }); });
}

// 等移动抽屉收起后再打开会员弹窗。
function chooseMembershipFromMenu() {
  dismissDrawer(() => { if (clientAccount.value) showClientCommerce('membership'); });
}

// 从侧边栏打开语言弹窗或反馈页面。
function selectSidebarAction(action: 'language' | 'feedback') {
  if (action === 'language') languageOpen.value = true;
  else if (!clientAccount.value) showClientAuth('login');
  else void router.push({ name: 'feedback' });
}

// 切回桌面布局时关闭手机菜单。
function updateMenuLayout() {
  if (!mobileLayout.matches) menuOpen.value = false;
}
const currentLabel = computed(() => navigationLabel(String(route.name)) ??
  (route.name === 'search' ? discoveryText('search') :
    route.name === 'commerce-orders' || route.name === 'check-in' ? ct(String(route.meta.title)) :
    t(route.name === 'feedback-new' ? 'newFeedback' :
      route.name === 'feedback' || route.name === 'feedback-detail' ? 'feedbackLink' : 'notFound')));
const stars=computed(()=>accountRealtime.value?.assets.stars.toLocaleString(clientLanguage.value));
const accountName = computed(() => clientAccount.value?.nickname?.trim() || navigationLabel('account'));
const memberLabel=computed(()=>{
  const account=accountRealtime.value;
  if (account?.membership?.tier === 'plusx5') return 'PLUS ×5';
  if (account?.membership?.tier === 'plus') return 'PLUS';
  return account?.trialEndsAt ? t('membershipTrial') : 'AIP PLUS';
});

// 收起账号菜单，按 Escape 时把键盘焦点还给触发按钮。
function closeAccountMenu(restoreFocus = false) {
  const menu = accountMenu.value;
  if (!menu?.open) return;
  menu.open = false;
  if (restoreFocus) menu.querySelector('summary')?.focus();
}

// 点击菜单外，或用 Tab 将焦点移出时收起菜单。
function dismissAccountMenu(event: PointerEvent | FocusEvent) {
  const target = event instanceof FocusEvent ? event.relatedTarget : event.target;
  if (target instanceof Node && !accountMenu.value?.contains(target)) closeAccountMenu();
}

watch(() => route.fullPath, () => closeAccountMenu());
watch([()=>route.path,()=>clientAccount.value?.id],()=>{clientPurchaseTarget.value=undefined;});

// 回到前台时补齐休眠期间可能错过的账号更新。
function refreshVisibleAccount() {
  if (document.visibilityState!=='visible' || !clientAccount.value) return;
  if (accountOverview.value || !accountRealtime.value) void refreshClientOverview();
}
onMounted(() => {
  void restoreClientSession();
  mobileLayout.addEventListener('change', updateMenuLayout);
  document.addEventListener('visibilitychange',refreshVisibleAccount);
  document.addEventListener('pointerdown', dismissAccountMenu);
});
onUnmounted(() => {
  stopFeedback();
  mobileLayout.removeEventListener('change', updateMenuLayout);
  document.removeEventListener('visibilitychange',refreshVisibleAccount);
  document.removeEventListener('pointerdown', dismissAccountMenu);
});
</script>

<template>
  <div v-if="route.name" class="client-shell app-shell" :class="{ 'client-chat-page': route.name === 'chat', 'client-chat-open': chatOpen }">
    <aside class="app-sidebar">
      <RouterLink to="/" class="brand" :aria-label="t('home')">
        <span class="orbit-logo">a<span>i</span></span>
        <div>aip<span class="brand-tagline">{{ t('tagline') }}</span></div>
      </RouterLink>
      <ClientNavigation :chat-unread="chatUnread" :market-pending-requests="accountRealtime?.marketPendingRequests" />
      <div class="client-sidebar-bottom">
        <ClientMembershipTrigger v-if="clientAccount" :label="memberLabel" @open="showClientCommerce('membership')" />
        <ClientSidebarActions @select="selectSidebarAction" />
      </div>
    </aside>

    <div class="app-main">
      <header class="topbar">
        <span class="client-page-label">{{ currentLabel }}</span>
        <button type="button" class="mobile-brand mobile-menu-trigger" :aria-label="t('openMenu')" aria-haspopup="dialog" :aria-expanded="menuOpen" @click="menuOpen = true"><span class="orbit-logo">a<span>i</span></span><strong>aip</strong></button>
        <div class="topbar-actions client-topbar-actions">
          <template v-if="clientAccount">
            <RouterLink :to="{name:'account',query:{buy:'recharge'}}" class="client-wallet-link" :aria-label="ct('星币余额 ')+(stars??ct('未加载'))" :title="ct('充值星币')">
              <UiIcon name="diamond" :size="16" /><span>{{ stars??'—' }}</span>
            </RouterLink>
            <details ref="accountMenu" class="client-account-menu" @keydown.esc.stop.prevent="closeAccountMenu(true)" @focusout="dismissAccountMenu">
              <summary class="client-account-trigger" :title="accountName">
                <ClientAccountAvatar class="client-header-avatar" />
                <span class="client-account-name">{{ accountName }}</span>
                <UiIcon name="chevron-right" :size="13" class="client-account-arrow" />
              </summary>
              <nav class="client-account-options" :aria-label="navigationLabel('account')">
                <RouterLink :to="{ name: 'account' }" @click="closeAccountMenu()"><UiIcon name="user" :size="16" />{{ navigationLabel('account') }}</RouterLink>
                <button type="button" aria-haspopup="dialog" @click="closeAccountMenu(true); passwordOpen = true"><UiIcon name="lock" :size="16" />{{ t('changePassword') }}</button>
                <button type="button" class="client-account-exit" aria-haspopup="dialog" @click="closeAccountMenu(true); logoutOpen = true"><UiIcon name="logout" :size="16" />{{ ct('退出登录') }}</button>
              </nav>
            </details>
          </template>
          <template v-else>
            <button type="button" class="client-auth-trigger" @click="showClientAuth('login')">{{ t('login') }}</button>
            <button type="button" class="client-primary" @click="showClientAuth('register')">{{ t('register') }}</button>
          </template>
        </div>
      </header>
      <main class="client-content"><RouterView :key="route.name === 'chat' ? 'chat:' + (clientAccount?.id ?? '') : route.name === 'feedback-detail' ? route.path : route.name === 'commerce-orders' ? 'account' : route.name" /></main>
    </div>
    <ClientNavigation v-if="!chatOpen" :chat-unread="chatUnread" :market-pending-requests="accountRealtime?.marketPendingRequests" mobile />
    <ClientDialog v-model="menuOpen" drawer="left" :close-label="t('close')" :title="navigationLabel('menu')" @closed="navigateFromMenu">
      <template #header>
        <RouterLink to="/" class="brand mobile-drawer-brand" :aria-label="t('home')" @click.capture.prevent="chooseMenuItem('discover')">
          <span class="orbit-logo">a<span>i</span></span>
          <div>aip<span class="brand-tagline">{{ t('tagline') }}</span></div>
        </RouterLink>
      </template>
      <ClientNavigation :chat-unread="chatUnread" :market-pending-requests="accountRealtime?.marketPendingRequests" drawer @select="chooseMenuItem" />
      <template #footer>
        <div class="client-sidebar-bottom">
          <ClientMembershipTrigger v-if="clientAccount" :label="memberLabel" @open="chooseMembershipFromMenu" />
          <ClientSidebarActions @select="dismissDrawer(() => selectSidebarAction($event))" />
        </div>
      </template>
    </ClientDialog>
    <ClientLogoutDialog v-model="logoutOpen" />
    <ClientLanguageDialog v-model="languageOpen" />
    <ClientPasswordDialog v-model="passwordOpen" />
    <ClientAuthDialog v-if="clientAuthDialog" />
    <CharacterPurchaseRequestDialog v-if="clientAccount" :key="clientAccount.id" />
    <ClientCommercePanel v-if="clientAccount" :key="clientAccount.id" />
    <ClientToast shared />
  </div>
</template>

<style scoped>
.client-topbar-actions { margin-left: auto; gap: 10px; min-width: 0; font-size: 14px; }
.client-shell .client-auth-trigger { border: 0; background: transparent; }
.client-account-menu { position: relative; min-width: 0; max-width: 192px; }
.client-wallet-link + .client-account-menu { margin-inline-start: 4px; }
.client-account-trigger {
  display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 38px; list-style: none; cursor: pointer;
  padding: 4px 0; border-radius: 6px; color: var(--text); line-height: 1.25;
}
.client-account-trigger::-webkit-details-marker { display: none; }
.client-account-trigger:hover .client-account-arrow, .client-account-menu[open] .client-account-arrow { color: var(--purple); }
.client-account-trigger:focus-visible, .client-account-options :focus-visible { outline: 1px solid var(--purple); outline-offset: 2px; }
.client-header-avatar { width: 28px; height: 28px; font-size: 13px; font-weight: 600; }
.client-account-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 550; }
.client-account-arrow { flex: none; color: var(--muted); transform: rotate(90deg); }
.client-account-menu[open] .client-account-arrow { transform: rotate(-90deg); }
.client-account-options {
  position: absolute; inset-block-start: calc(100% + 7px); inset-inline-end: 0; display: grid; min-width: 148px;
  max-width: calc(100vw - 38px); padding: 4px; border: 1px solid var(--ui-control-border); border-radius: 10px;
  background: var(--ui-panel-raised); box-shadow: 0 8px 24px #09070da3;
}
.client-account-menu:not([open]) .client-account-options { display: none; }
.client-account-options :is(a, button) { display: flex; align-items: center; gap: 8px; min-height: 42px; padding: 6px 9px; border: 0; border-radius: 7px; background: transparent; color: var(--text); text-align: start; text-decoration: none; }
.client-account-options :is(a, button):hover { background: var(--ui-control-bg); }
.client-account-options svg { flex: none; color: var(--muted); }
.client-account-options .client-account-exit { color: var(--ui-danger); }
.client-account-exit svg { color: currentColor; }
.client-wallet-link { display:inline-flex; align-items:center; flex:none; gap:4px; min-height:31px; padding:4px 8px; border:1px solid var(--ui-control-border); border-radius:7px; background:var(--ui-panel-raised); color:var(--gold); font-variant-numeric:tabular-nums; }
.client-wallet-link svg { flex:none; }
.client-page-label { font-size: 14px; }
.client-sidebar-bottom { width: 100%; margin-top: auto; display: grid; gap: 4px; }
@media (min-width: 701px) and (max-width: 1000px) {
  .app-sidebar .sidebar-membership { display: grid; place-items: center; padding: 10px 0; }
  .app-sidebar .sidebar-membership :deep(.sidebar-membership-copy) { display: none; }
}
.mobile-drawer-brand { padding: 4px 0; }
.client-shell .mobile-menu-trigger { padding: 0; border: 0; background: transparent; }
@media (min-width: 701px) {
  .client-chat-page .client-content {
    --chat-topbar: 76px;
    --chat-frame-top: 36px;
    --chat-frame-bottom: 28px;
    padding-block: var(--chat-frame-top) var(--chat-frame-bottom);
  }
}
@media (min-width: 701px) and (max-width: 1000px) {
  .client-chat-page .client-content { --chat-topbar: 65px; }
}

@media (max-width: 700px) {
  .client-page-label { display: none; }
  .client-topbar-actions { gap: 6px; min-width: 0; }
  .client-account-menu { max-width: min(128px, 38vw); }
  .client-account-trigger { gap: 5px; min-height: 36px; font-size: 12px; }
  .client-header-avatar { width: 26px; height: 26px; font-size: 12px; }
  .client-wallet-link { font-size:12px; }
  .client-topbar-actions button { white-space: nowrap; }
  .client-content { padding-bottom: calc(92px + env(safe-area-inset-bottom, 0px)); }
  .client-chat-open .topbar { display: none; }
  .client-chat-page .client-content {
    --chat-topbar: 62px;
    --chat-frame-top: 24px;
    --chat-frame-bottom: calc(92px + env(safe-area-inset-bottom, 0px));
    padding-block: var(--chat-frame-top) var(--chat-frame-bottom);
  }
  .client-chat-open .client-content {
    --chat-topbar: 0px;
    --chat-frame-top: 0px;
    --chat-frame-bottom: 0px;
    padding: 0;
  }
}
</style>
