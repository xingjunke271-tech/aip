<script setup lang="ts">
import { clientText as ct } from '../locales/client';

import { onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { navigationLabel } from '../locales/client-language';
import UiIcon from './UiIcon.vue';
import { clientNavigation } from '../router/client-navigation';

const props = defineProps<{ mobile?: boolean; drawer?: boolean; chatUnread?: number; marketPendingRequests?: number }>();
const emit = defineEmits<{ select: [name: string] }>();

// 为对应导航入口显示未读或待处理数量。
function itemBadge(name:string) {
  const count=name==='chat'?props.chatUnread:name==='market'?props.marketPendingRequests:undefined;
  return count && count>99?'99+':count;
}

// 将数字气泡的含义并入导航入口的无障碍名称。
function itemLabel(item: typeof clientNavigation[number]) {
  const label = navigationLabel(item.name) ?? item.label;
  const badge=itemBadge(item.name);
  return badge ? label+' · '+ct(item.name==='market'?'{0} 条待处理购买申请':'{0} 条未读消息',badge) : label;
}

// 抽屉导航先交给父级关闭面板，再执行跳转。
function select(event: MouseEvent, name: string) {
  if (!props.drawer || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  emit('select', name);
}
const route = useRoute();
const hidden = ref(false);
let lastY = 0;
let revealTimer: number | undefined;

// 停止计时并还原导航位置。
function reveal() {
  window.clearTimeout(revealTimer);
  hidden.value = false;
}

// 仅响应页面滚动，忽略弹窗滚动和手机回弹。
function trackScroll() {
  const root = document.documentElement;
  const maxY = Math.max(0, root.scrollHeight - root.clientHeight);
  const nextY = Math.max(0, Math.min(window.scrollY, maxY));
  if (document.body.style.position === 'fixed') { lastY = nextY; return; }
  const delta = nextY - lastY;
  lastY = nextY;
  if (nextY === 0 || delta < 0) { reveal(); return; }
  if (delta === 0) return;
  hidden.value = true;
  window.clearTimeout(revealTimer);
  revealTimer = window.setTimeout(reveal, 1500);
}

onMounted(() => {
  if (!props.mobile) return;
  lastY = window.scrollY;
  window.addEventListener('scroll', trackScroll, { passive: true });
});
onUnmounted(() => {
  if (!props.mobile) return;
  window.removeEventListener('scroll', trackScroll);
  window.clearTimeout(revealTimer);
});
watch(() => route.fullPath, () => { if (props.mobile) reveal(); });
</script>

<template>
  <nav :class="mobile ? ['mobile-nav', 'client-quick-nav', { 'client-quick-nav-hidden': hidden }] : 'desktop-nav'" :aria-label="mobile ? ct('移动端导航') : ct('主导航')">
    <template v-for="item in clientNavigation" :key="item.name">
      <RouterLink
        v-if="item.available"
        :to="{ name: item.name }"
        :class="{ active: route.name === item.name || item.name === 'discover' && route.name === 'search' || item.name === 'account' && (route.name === 'commerce-orders' || route.name === 'check-in') }"
        :aria-label="itemLabel(item)"
        @click.capture="select($event, item.name)"
      >
        <span class="nav-icon">
          <UiIcon :name="item.icon" :size="21" />
          <span v-if="itemBadge(item.name)" class="nav-unread" aria-hidden="true">{{ itemBadge(item.name) }}</span>
        </span>
        <span>{{ navigationLabel(mobile && item.name === 'account' ? 'me' : item.name) ?? item.label }}</span>
      </RouterLink>
      <a v-else aria-disabled="true" role="link" :aria-label="(navigationLabel(item.name) ?? item.label) + ' · ' + navigationLabel('unavailable')" :title="navigationLabel('unavailable')">
        <UiIcon :name="item.icon" :size="21" />
        <span>{{ navigationLabel(mobile && item.name === 'account' ? 'me' : item.name) ?? item.label }}</span>
      </a>
    </template>
  </nav>
</template>

<style scoped>
a[aria-disabled="true"] { opacity: .55; cursor: default; }
.desktop-nav > a > .nav-icon, .nav-icon { display: inline-flex; flex: none; }
.nav-unread {
  position: absolute;
  inset-inline-end: 12px;
  top: 50%;
  translate: 0 -50%;
  display: grid;
  place-items: center;
  min-width: 17px;
  height: 17px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--purple);
  color: var(--ui-accent-ink);
  font-size: 10px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  white-space: nowrap;
}
@media (min-width: 701px) and (max-width: 1000px) {
  .desktop-nav .nav-icon { position: relative; }
  .desktop-nav .nav-unread { top: -5px; inset-inline-end: auto; inset-inline-start: 70%; translate: none; }
}
@media (max-width: 700px) {
  .client-quick-nav {
    --quick-nav-gap: 12px;
    bottom: calc(var(--quick-nav-gap) + env(safe-area-inset-bottom, 0px));
    left: calc(var(--quick-nav-gap) + env(safe-area-inset-left, 0px));
    right: calc(var(--quick-nav-gap) + env(safe-area-inset-right, 0px));
    height: 64px;
    max-width: 460px;
    margin-inline: auto;
    padding: 5px 8px;
    border: 1px solid #ffffff31;
    border-radius: 999px;
    background: #1b181fe8;
    box-shadow: 0 7px 24px #09070c63;
    transform: translateY(0);
    transition: transform .26s ease;
  }
  .client-quick-nav-hidden:not(:focus-within) {
    transform: translateY(calc(100% + var(--quick-nav-gap) + env(safe-area-inset-bottom, 0px) + 24px));
    pointer-events: none;
  }
  .client-quick-nav a { min-width: 0; gap: 3px; color: #e1dae8; font-size: 10px; line-height: 1.2; text-align: center; }
  .client-quick-nav a > span:not(.nav-icon) { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .client-quick-nav .nav-icon { position: relative; }
  .client-quick-nav .nav-unread { top: -5px; inset-inline-end: auto; inset-inline-start: 70%; translate: none; }
  .client-quick-nav a.active { color: #edcc86; }
  .client-quick-nav a.active svg { filter: drop-shadow(0 0 7px #edcc8677); }
}
@media (prefers-reduced-motion: reduce) {
  .client-quick-nav { transition: none; }
}
</style>
