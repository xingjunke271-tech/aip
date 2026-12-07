<script setup lang="ts">
import { clientText as ct } from '../../locales/client';

import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ClientChatConversation, ClientChatUpdate } from '@aip/contracts';
import affinityStages from '@aip/contracts/affinity-stages.json';
import { clientAccount, listClientChats, readClientChatProfile } from '../../api/client-api';
import { chatConnected, isChatOnline, onChatUpdate } from '../../api/client-chat-socket';
import ClientButton from '../../components/ClientButton.vue';
import UiIcon from '../../components/UiIcon.vue';
import ChatConversationPanel from './ChatConversationPanel.vue';

const route = useRoute();
const router = useRouter();
const characterId = computed(() => typeof route.params.id === 'string' ? route.params.id : '');
const chats = ref<ClientChatConversation[]>([]);
const profiles = reactive(new Map<string, ClientChatConversation>());
const character = computed(() => findProfile(characterId.value));
const listError = ref('');
const profileError = ref('');
const listed = ref(false);
let disposed = false;
let listRequest: Promise<void> | undefined;
let foregroundRefresh: Promise<void> | undefined;

// 优先使用会话列表资料，尚未开聊时复用已读取的角色。
function findProfile(id: string) {
  return chats.value.find(chat => chat.characterId === id) ?? profiles.get(id);
}

// 初次打开及重连时更新列表，切换角色时保留现有列表。
function refreshList() {
  if (disposed || !clientAccount.value) return Promise.resolve();
  return listRequest ??= (async () => {
    try {
      const { data } = await listClientChats();
      if (disposed) return;
      chats.value = data;
      listError.value = '';
      listed.value = true;
    } catch (failure) {
      if (!disposed) listError.value = failure instanceof Error ? failure.message : ct('会话加载失败');
    } finally { listRequest = undefined; }
  })();
}

// 从发现页进入新角色时补齐资料，切换后忽略旧请求的失败提示。
async function loadProfile(id: string, refresh = false) {
  if (!id || !clientAccount.value) return;
  if (!listed.value && !refresh) await refreshList();
  if (disposed || characterId.value !== id || (!refresh && findProfile(id))) return;
  try {
    const { data } = await readClientChatProfile(id);
    if (!disposed) profiles.set(id, data);
    if (characterId.value === id) profileError.value = '';
  } catch (failure) {
    if (!disposed && characterId.value === id && !findProfile(id)) {
      profileError.value = failure instanceof Error ? failure.message : ct('角色加载失败');
    }
  }
}

// 回到聊天窗口时读取最新会话资料，直接从发现页进入的角色也能更新。
function refreshVisibleProfiles() {
  if (document.hidden || foregroundRefresh) return;
  foregroundRefresh = refreshList().then(async () => {
    const id = characterId.value;
    if (!chats.value.some(chat => chat.characterId === id)) await loadProfile(id, true);
  }).finally(() => { foregroundRefresh = undefined; });
}

// 更新会话摘要，收到新消息时把对应会话移到顶部。
function updatePreview(id: string, patch: Partial<ClientChatConversation>) {
  const profile = findProfile(id);
  if (!profile) {
    if (patch.lastText !== undefined || patch.unreadCount) void refreshList();
    return;
  }
  Object.assign(profile, patch);
  if (patch.lastText !== undefined) chats.value = [profile, ...chats.value.filter(chat => chat.characterId !== id)];
}

// 会话落库后即显示在列表中，先合并已在途的列表请求。
async function showOpenedChat(id: string) {
  await listRequest;
  if (disposed || chats.value.some(chat => chat.characterId === id)) return;
  const profile = profiles.get(id);
  if (profile) chats.value = [profile, ...chats.value];
}

// 只把实时状态和消息摘要写入列表，正文交由对应的聊天面板处理。
function applyChat(event: ClientChatUpdate) {
  const patch: Partial<ClientChatConversation> = {};
  if (event.unreadCount !== undefined) patch.unreadCount = event.unreadCount;
  if (event.canSend !== undefined) patch.canSend = event.canSend;
  if (event.ownsCompanion !== undefined) patch.ownsCompanion = event.ownsCompanion;
  if (event.affinity) patch.affinity = event.affinity;
  const last = event.messages?.at(-1);
  if (last) patch.lastText = last.photo && last.photo !== 'ready' ? '' : last.text;
  updatePreview(event.characterId, patch);
}

watch(characterId, id => {
  profileError.value = '';
  void loadProfile(id);
}, { immediate: true });

// 会话列表重连后也能补齐资料，及时清除之前的单独加载错误。
watch(character, profile => {
  if (profile) profileError.value = '';
});

watch([characterId, () => chats.value[0]?.characterId], ([selected, first]) => {
  if (route.name !== 'chat' || selected || !first || window.matchMedia('(max-width: 700px)').matches) return;
  void router.replace({ name: 'chat', params: { id: first }, query: route.query, hash: route.hash });
});

const removeListener = onChatUpdate(applyChat);
let wasConnected = chatConnected.value;
watch(chatConnected, connected => {
  if (!connected) return;
  if (wasConnected) void refreshList();
  wasConnected = true;
});
onMounted(() => {
  void refreshList();
  window.addEventListener('focus', refreshVisibleProfiles);
  document.addEventListener('visibilitychange', refreshVisibleProfiles);
});
onUnmounted(() => {
  disposed = true;
  window.removeEventListener('focus', refreshVisibleProfiles);
  document.removeEventListener('visibilitychange', refreshVisibleProfiles);
  removeListener();
});
</script>

<template>
  <section v-if="clientAccount" class="chat-workspace-live" :class="{ 'has-thread': characterId, 'has-character': character?.coverUrl }">
    <aside class="ui-panel chat-list" :aria-label="ct('会话列表')">
      <div class="chat-list-title"><h1>{{ ct('心动对话') }}</h1><span v-if="chats.length" class="ui-tag">{{ chats.length }}</span></div>
      <div class="chat-list-items ui-scrollbar">
        <RouterLink v-for="item in chats" :key="item.characterId" class="chat-thread"
          :class="{ active: item.characterId === characterId }" :to="{ name: 'chat', params: { id: item.characterId } }">
          <span class="chat-thread-avatar" :class="{ 'chat-affinity-ring': item.affinity }"
            :style="item.affinity && {
              '--affinity-progress': item.affinity.current.toFixed(1) + '%',
              '--affinity-stage-color': affinityStages[item.affinity.stage - 1]?.color,
            }">
            <span class="ui-avatar" aria-hidden="true"><img v-if="item.coverUrl" :src="item.coverUrl" alt="" /><template v-else>{{ item.name.slice(0, 1) }}</template></span>
            <span v-if="item.canSend" class="chat-thread-dot" :class="{ online: isChatOnline(item.online) }"
              role="img" :aria-label="isChatOnline(item.online) ? ct('在线') : ct('离线')" />
          </span>
          <span class="chat-thread-copy">
            <span class="chat-thread-name">
              <strong>{{ item.name }}</strong>
              <span v-if="item.ownsCompanion" class="ui-tag ui-tone-gold chat-thread-tag">{{ ct('专属') }}</span>
              <span v-else-if="item.affinity?.privateRole" class="ui-tag ui-tone-muted chat-thread-tag">{{ ct('他人持有') }}</span>
            </span>
            <span v-if="item.affinity" class="chat-affinity-label">{{ ct('好感度') }} {{ item.affinity.current.toFixed(1) }}%</span>
            <small>{{ item.lastText }}</small>
          </span>
          <span v-if="item.unreadCount" class="chat-unread" :aria-label="ct('{0} 条未读消息',item.unreadCount)">{{ item.unreadCount > 99 ? '99+' : item.unreadCount }}</span>
        </RouterLink>
        <div v-if="listError" class="chat-list-error">
          <p class="client-error" role="alert">{{ listError }}</p>
          <ClientButton variant="text" size="small" @click="refreshList">{{ ct('重试') }}</ClientButton>
        </div>
        <p v-else-if="listed && !chats.length" class="client-muted">{{ ct('还没有对话。') }}</p>
      </div>
      <footer class="chat-list-footer">
        <RouterLink to="/" class="ui-button ui-button-text chat-discover-link">{{ ct('去发现角色') }} <UiIcon name="arrow" :size="16" /></RouterLink>
      </footer>
    </aside>
    <KeepAlive :max="8">
      <ChatConversationPanel v-if="characterId" :key="characterId" :character-id="characterId" :character="character" :profile-error="profileError"
        @opened="showOpenedChat" @preview="updatePreview" @retry-profile="loadProfile(characterId)" />
    </KeepAlive>
    <aside v-if="character?.coverUrl" class="ui-panel chat-character" :aria-label="ct('角色')">
      <img :src="character.coverUrl" alt="" />
      <h2>{{ character.name }}</h2>
    </aside>
  </section>
</template>

<style scoped>
.chat-workspace-live {
  --chat-viewport:100vh;
  --chat-height:max(300px,calc(var(--chat-viewport) - var(--chat-topbar, 76px) - var(--chat-frame-top, 36px) - var(--chat-frame-bottom, 28px)));
  display:grid; grid-template-columns:minmax(200px,248px) minmax(0,1fr); gap:12px;
}
@supports (height: 100dvh) { .chat-workspace-live { --chat-viewport:100dvh; } }
.chat-list { display:flex; flex-direction:column; height:var(--chat-height); min-height:0; }
.chat-list-title { flex:none; display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:12px; }
.chat-list h1 { margin:0; font-size:21px; }
.chat-list-title .ui-tag { font-size:11px; padding:2px 6px; }
.chat-list-items { display:flex; flex-direction:column; flex:1; gap:8px; min-height:0; overflow:auto; overscroll-behavior:contain; }
.chat-thread { flex:none; display:flex; align-items:center; gap:9px; padding:9px; border-radius:9px; }
.chat-thread.active, .chat-thread:hover { background:var(--ui-panel-raised); --presence-edge:var(--ui-panel-raised); }
.chat-thread-avatar { display:inline-grid; place-items:center; position:relative; flex:none; width:44px; height:44px; }
.chat-thread-avatar.chat-affinity-ring > .ui-avatar { width:36px; height:36px; }
.chat-workspace-live :deep(.chat-affinity-ring) {
  border-radius:50%; background:#4b4057;
  background:conic-gradient(var(--affinity-stage-color,var(--purple)) var(--affinity-progress), #4b4057 var(--affinity-progress));
}
.chat-workspace-live :deep(.chat-affinity-ring > .ui-avatar) { box-shadow:0 0 0 1px var(--surface); }
.chat-thread-dot {
  position:absolute; inset-inline-end:-1px; inset-block-end:0;
  width:12px; height:12px; border:2px solid var(--presence-edge,var(--surface)); border-radius:50%; background:#847c90;
}
.chat-thread-dot.online { background:#77d6a0; }
.chat-thread-copy { flex:1; min-width:0; display:grid; }
.chat-thread-name { min-width:0; display:flex; align-items:center; justify-content:space-between; gap:6px; }
.chat-thread-copy strong { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.chat-thread-tag { flex:none; padding:1px 4px; font-size:10px; white-space:nowrap; }
.chat-thread-tag.ui-tone-gold {
  padding:2px 6px; border:1px solid currentColor; border-radius:calc(var(--ui-radius) / 3); line-height:1;
  border-color:color-mix(in srgb, currentColor 35%, transparent);
  background:color-mix(in srgb, var(--gold) 12%, var(--ui-panel-raised));
}
.chat-thread small { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; color:var(--muted); }
.chat-affinity-label { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
.chat-unread { margin-inline-start:auto; padding:2px 6px; border-radius:999px; color:var(--text); background:var(--ui-panel-raised); font-size:12px; font-variant-numeric:tabular-nums; white-space:nowrap; }
.chat-list-error { display:flex; align-items:center; gap:8px; }
.chat-list-error p { margin:0; min-width:0; overflow-wrap:anywhere; }
.chat-list-error :deep(.ui-button) { flex-shrink:0; }
.chat-list-footer { flex:none; padding-top:8px; border-top:1px solid var(--border); }
.chat-list-footer .chat-discover-link { min-height:32px; padding:4px 8px; }
.chat-character { display:none; }
@media (min-width:1180px) {
  .chat-workspace-live.has-thread.has-character { grid-template-columns:minmax(195px,238px) minmax(0,1fr) minmax(150px,210px); }
  .chat-character { display:block; align-self:start; text-align:center; padding:13px; }
  .chat-character img { display:block; width:100%; aspect-ratio:3 / 4; object-fit:cover; border-radius:9px; }
  .chat-character h2 { margin:12px 0 4px; font-size:18px; }
}
@media (max-width:700px) {
  .chat-workspace-live { grid-template-columns:minmax(0,1fr); }
  .has-thread .chat-list { display:none; }
}
</style>
