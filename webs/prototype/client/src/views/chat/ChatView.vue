<script setup lang="ts">
import UserAvatar from "../../components/UserAvatar.vue";
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  account,
  canChat,
  canUseCharacterAction,
  characterActions,
  characterCover,
  characters,
  chatDrafts,
  consumeMessage,
  findCharacter,
  growProgress,
  privateModes,
  getUnlockedProgress,
  messages,
  notify,
  openDialog,
  portrait,
  totalQuota,
  refreshDailyEntitlements,
  type DemoMessage,
  type DemoPhoto,
} from "../../prototype/state";
import UiIcon from "@client/components/UiIcon.vue";
import ChatPhotoPreview from "./ChatPhotoPreview.vue";
import { loadChatPhoto, saveChatPhoto } from "../../prototype/chatPhoto";
import { formatProgress, type CharacterAction } from "../../prototype/characterProgress";
import { mediaTicketCosts } from "../../prototype/mediaTicketConfig";
import {
  chooseDemoReplyKind,
  planChatReply,
  type ReplyKind,
} from "../../prototype/chatReplyPolicy";
import { createDemoReply } from "../../prototype/chatContent";
const chatActions: CharacterAction[] = ["gift", "image", "call"];
const route = useRoute();
const router = useRouter();
const character = computed(() => findCharacter(String(route.params.id ?? "")));
const privateTheme = computed(() => {
  const current = character.value;
  return !!current && !!privateModes[current.id] && canUseCharacterAction(current, "advanced");
});
const photoPreview = ref<Pick<DemoPhoto, "id" | "characterId" | "name" | "image"> | null>(null);
const photoPreviewOpen = ref(false);

// 打开聊天留影的大图预览，查看和下载不消耗心动券。
function previewPhoto(message: DemoMessage) {
  const c = character.value;
  if (!c || !message.image) return;
  photoPreview.value = { id: message.id, characterId: c.id, name: c.name, image: message.image };
  photoPreviewOpen.value = true;
}

const offline = computed(() => character.value?.online === false);
const conversationCharacters = computed(() =>
  characters.filter((c) => canChat(c) || !!messages[c.id]?.length),
);
const draft = computed({
  // 读取当前角色尚未发送的草稿。
  get: () => chatDrafts[String(route.params.id ?? "")] ?? "",
  // 按角色保留草稿，离线或切换页面不清空。
  set: (value: string) => { chatDrafts[String(route.params.id ?? "")] = value; },
});
const headerMenu = ref(false);
const chatSettingsDialog = ref<HTMLDialogElement | null>(null);
// 打开当前角色的聊天设置，集中管理私密模式及媒体自动解锁。
function openChatSettings() {
  headerMenu.value = false;
  chatSettingsDialog.value?.showModal();
}
const mediaUnlockDialog = ref<HTMLDialogElement | null>(null);
const selectedMedia = ref<DemoMessage | null>(null);
// 打开媒体解锁确认，费用与余额只在弹窗展示。
async function openMediaUnlock(message: DemoMessage) {
  selectedMedia.value = message;
  await nextTick();
  mediaUnlockDialog.value?.showModal();
}
// 确认解锁当前卡片，关闭确认窗后执行生成。
function confirmMediaUnlock() {
  const message = selectedMedia.value;
  const id = character.value?.id;
  mediaUnlockDialog.value?.close();
  if (message && id) void unlockMedia(message, id);
}
// 从解锁确认进入心动券购买，不自动解锁原卡片。
function buyMediaTickets() {
  mediaUnlockDialog.value?.close();
  openDialog("buy-tickets");
}
// 按角色切换私密模式，未解锁或无互动资格时不允许开启。
function togglePrivateMode() {
  const c = character.value;
  if (!c || !canUseCharacterAction(c, "advanced")) return;
  privateModes[c.id] = !privateModes[c.id];
  notify(privateModes[c.id] ? "私密模式已开启" : "私密模式已关闭");
}
const voiceInput = ref(false);
const recording = ref(false);
const recordingSeconds = ref(0);
const voiceDraft = ref("今天有点累，想听你说说话。");
const playingId = ref<number | null>(null);
const expandedVoiceText = ref<number[]>([]);
// 展开或收起已解锁角色语音的文字，不触发播放或扣费。
function toggleVoiceText(id: number) {
  expandedVoiceText.value = expandedVoiceText.value.includes(id)
    ? expandedVoiceText.value.filter((value) => value !== id)
    : [...expandedVoiceText.value, id];
}
const replyNotice = ref("");
let recordTimer: ReturnType<typeof setInterval> | undefined;
const cancelRecording = ref(false);
let recordingStartedAt = 0;
let pointerStartY = 0;
// 开始按住说话的原型计时，不采集麦克风。
function startVoice() {
  if (recording.value || sending.value) return;
  recording.value = true;
  cancelRecording.value = false;
  recordingSeconds.value = 0;
  recordingStartedAt = Date.now();
  recordTimer = setInterval(() => {
    recordingSeconds.value = Math.floor(
      (Date.now() - recordingStartedAt) / 1000,
    );
    if (recordingSeconds.value >= 60) finishVoice();
  }, 200);
}
// 取消录音并清理计时，保留当前输入方式和文字草稿。
function cancelVoice() {
  clearInterval(recordTimer);
  recording.value = false;
  recordingSeconds.value = 0;
  cancelRecording.value = false;
}
// 松开后发送示例语音，上滑或录音太短时不发送。
function finishVoice() {
  if (!recording.value) return;
  const duration = Date.now() - recordingStartedAt;
  const cancelled = cancelRecording.value;
  clearInterval(recordTimer);
  recording.value = false;
  if (cancelled || duration < 1000) {
    cancelVoice();
    notify(cancelled ? "已取消发送" : "说话时间太短，请按住至少 1 秒");
    return;
  }
  recordingSeconds.value = Math.min(
    60,
    Math.max(1, Math.round(duration / 1000)),
  );
  send(voiceDraft.value, true);
}
// 捕获按住手势，支持移出按钮后继续判断松开与上滑。
function beginVoicePointer(event: PointerEvent) {
  if (event.button !== 0 || recording.value || sending.value) return;
  pointerStartY = event.clientY;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  startVoice();
}
// 上滑超过五十像素进入取消状态，移回可继续发送。
function moveVoicePointer(event: PointerEvent) {
  if (recording.value)
    cancelRecording.value = pointerStartY - event.clientY > 50;
}
// 在文字与语音输入间切换，保留未发送的文字。
function toggleVoiceInput() {
  if (voiceInput.value) {
    cancelVoice();
    voiceInput.value = false;
  } else openChatAction("voice");
}
// 使用设备朗读播放语音示例，播放失败不重复计费。
function playVoice(message: DemoMessage) {
  if (!("speechSynthesis" in window)) {
    notify("当前浏览器不支持语音播放");
    return;
  }
  window.speechSynthesis.cancel();
  if (playingId.value === message.id) {
    playingId.value = null;
    return;
  }
  const speech = new SpeechSynthesisUtterance(message.call?.playbackText ?? message.text);
  speech.lang = "zh-CN";
  speech.onend = () => {
    playingId.value = null;
  };
  speech.onerror = () => {
    playingId.value = null;
    notify("语音暂时无法播放，请稍后重试");
  };
  playingId.value = message.id;
  window.speechSynthesis.speak(speech);
}
// 解锁媒体卡片，冻结券后生成，失败退回，不重复扣聊天额度。
async function unlockMedia(message: DemoMessage, characterId: string) {
  const card = message.mediaCard;
  const owner = findCharacter(characterId);
  if (!card || !owner || !canChat(owner) || owner.online === false || !canUseCharacterAction(owner, card.kind) || !["locked", "failed"].includes(card.status)) return;
  if (account.mediaTickets < card.cost) {
    notify("心动券不足");
    openDialog("buy-tickets");
    return;
  }
  account.mediaTickets -= card.cost;
  card.status = "generating";
  try {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    if (findCharacter(characterId)?.online === false || !canUseCharacterAction(owner, card.kind)) throw new Error("unavailable");
    if (card.kind === "image") {
      const image = await loadChatPhoto(characterId);
      if (findCharacter(characterId)?.online === false || !canUseCharacterAction(owner, "image")) throw new Error("unavailable");
      saveChatPhoto(owner, message, image);
    } else {
      message.text = card.content;
      message.voice = { seconds: Math.max(3, Math.round(card.content.length / 4)) };
    }
    card.status = "ready";
  } catch {
    account.mediaTickets += card.cost;
    card.status = "failed";
  }
}
// 打开聊天功能，拍照入口直接展示心动券确认。
function openChatAction(action: CharacterAction) {
  const c = character.value;
  if (!c || (offline.value && action !== "voice")) return;
  if (!canUseCharacterAction(c, action)) {
    openDialog(action, c.id);
    return;
  }
  if (action === "voice") {
    voiceInput.value = !voiceInput.value;

    return;
  }
  if (
    action === "video" &&
    account.mediaTickets < mediaTicketCosts[action]
  ) {
    send(
      "想看一段你的视频。",
      false,
      action,
    );
    return;
  }
  openDialog(action, c.id);
}
const sending = ref(false);
const stream = ref("");
const messageArea = ref<HTMLElement | null>(null);
const conversation = computed(() =>
  character.value ? (messages[character.value.id] ?? []) : [],
);
let timer: ReturnType<typeof setInterval> | undefined;
// 将会话滚动到最新消息。
async function scrollDown() {
  await nextTick();
  messageArea.value?.scrollTo({
    top: messageArea.value.scrollHeight,
    behavior: "smooth",
  });
}
// 停止当前原型输出，保留已输出的回复内容。
function stop() {
  clearInterval(timer);
  sending.value = false;
  stream.value = "";
}
// 发送消息并演示流式回复与好感度变化。
function send(input?: string, asVoice = false, requestedKind?: ReplyKind) {
  const c = character.value;
  const text = (input ?? draft.value).trim();
  if (!c || !canChat(c) || !text || sending.value) return;
  if (asVoice && !canUseCharacterAction(c, "voice")) {
    openDialog("progress", c.id);
    return;
  }
  refreshDailyEntitlements();
  const list = messages[c.id] ?? (messages[c.id] = []);
  if (offline.value) {
    list.push({
      id: Math.max(Date.now(), ...list.map((message) => message.id + 1)),
      role: "user",
      text,
      createdAt: Date.now(),
      awaitingOnline: true,
      ...(asVoice ? { voice: { seconds: Math.max(recordingSeconds.value, 1) } } : {}),
    });
    if (!input) draft.value = "";
    if (asVoice) cancelVoice();
    replyNotice.value = "";
    void scrollDown();
    return;
  }
  const lastReply = [...list].reverse().find((m) => m.role === "character");
  const mediaRequest =
    requestedKind ??
    (!/不要|别发|不用/.test(text) &&
    /(?:发|来|给|看|拍).*(?:照片|图片|自拍)/.test(text)
      ? "image"
      : !/不要|别发|不用/.test(text) && /(?:发|来|给|看|拍).*视频/.test(text)
        ? "video"
        : undefined);
  const kind =
    mediaRequest ??
    chooseDemoReplyKind(
      text,
      account.receiveVoiceMessages && canUseCharacterAction(c, "voice"),
      !!lastReply?.voice,
    );
  if (
    (kind === "image" || kind === "video") &&
    !canUseCharacterAction(c, kind)
  ) {
    openDialog("progress", c.id);
    return;
  }
  const cost = kind === "text" ? 0 : mediaTicketCosts[kind];
  if (kind === "voice" || kind === "image") {
    if (planChatReply(kind, account.mediaTickets, cost, totalQuota.value).blocked) {
      replyNotice.value = "聊天额度已用完，补充后可继续聊天。";
      return;
    }
    const content = kind === "voice"
      ? createDemoReply(c.id, getUnlockedProgress(c), text, [...list])
      : `${c.name}的日常照片`;
    const id = Math.max(Date.now(), ...list.map((message) => message.id + 1));
    if (!consumeMessage()) return;
    list.push({ id, role: "user", text, createdAt: Date.now(), ...(asVoice ? { voice: { seconds: Math.max(recordingSeconds.value, 1) } } : {}) });
    list.push({ id: id + 1, role: "character", text: "", createdAt: Date.now(), mediaCard: { kind, status: "locked", cost, content } });
    if (!input) draft.value = "";
    if (asVoice) cancelVoice();
    replyNotice.value = "";
    growProgress(c, 2, "chat");
    const reply = list[list.length - 1]!;
    const autoUnlock = kind === "voice" ? account.autoUnlockVoice : account.autoUnlockImage;
    if (autoUnlock && account.mediaTickets >= cost) void unlockMedia(reply, c.id);
    void scrollDown();
    return;
  }
  if ((kind === "video") && account.mediaTickets >= cost) {
    openDialog(kind, c.id);
    return;
  }
  let plan = planChatReply(kind, account.mediaTickets, cost, totalQuota.value);
  replyNotice.value = plan.fallback ? "心动券不足，本次改为文字回复。" : "";
  if (plan.blocked) {
    replyNotice.value = plan.fallback
      ? "心动券不足，聊天额度也已用完。补充后可继续聊天。"
      : "聊天额度已用完，补充后可继续聊天。";
    return;
  }
  const history = [...list];
  list.push({
    id: Date.now(),
    role: "user",
    text,
    createdAt: Date.now(),
    ...(asVoice
      ? { voice: { seconds: Math.max(recordingSeconds.value, 1) } }
      : {}),
  });
  if (!input) draft.value = "";
  if (asVoice) cancelVoice();
  sending.value = true;
  const answer =
    kind === "video"
      ? "那先用文字陪你一会儿。想聊聊今天的小事，还是让我起个话头？"
      : createDemoReply(c.id, getUnlockedProgress(c), text, history);
  let index = 0;
  const id = Date.now() + 1;
  timer = setInterval(() => {
    if (!canChat(c)) {
      stop();
      return;
    }
    if (!index) {
      refreshDailyEntitlements();
      plan = planChatReply(
        kind === "video" ? "text" : kind,
        account.mediaTickets,
        cost,
        totalQuota.value,
      );
      if (kind === "video") plan.fallback = true;
      if (plan.blocked) {
        replyNotice.value = "可用额度不足，尚未扣费，请补充后再试。";
        stop();
        return;
      }
      if (plan.fallback) replyNotice.value = "心动券不足，本次改为文字回复。";
      if (plan.kind === "voice") account.mediaTickets -= plan.ticketCost;
      else if (!consumeMessage()) {
        stop();
        return;
      }
      list.push({
        id,
        role: "character",
        text: "",
        createdAt: Date.now(),
        ...(plan.kind === "voice"
          ? { voice: { seconds: Math.max(3, Math.round(answer.length / 4)) } }
          : {}),
        ...(plan.fallback ? { notice: "心动券不足，已改为文字回复" } : {}),
      });
    }
    index = plan.kind === "voice" ? answer.length : index + 3;
    stream.value = answer.slice(0, index);
    const reply = list.find((m) => m.id === id);
    if (reply) reply.text = stream.value;
    void scrollDown();
    if (index >= answer.length) {
      growProgress(c, 2, "chat");
      stop();
    }
  }, 45);
  void scrollDown();
}
// 处理回车发送，同时保护中文输入法选字。
function onEnter(event: KeyboardEvent) {
  if (!event.isComposing) {
    event.preventDefault();
    send();
  }
}
watch(
  () => route.params.id,
  () => {
    stop();
    cancelVoice();
    voiceInput.value = false;
    headerMenu.value = false;
    chatSettingsDialog.value?.close();
    mediaUnlockDialog.value?.close();
    photoPreviewOpen.value = false;
    replyNotice.value = "";
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    playingId.value = null;
    void scrollDown();
  },
);
watch(
  () => conversation.value.length,
  () => {
    void scrollDown();
  },
);
onBeforeUnmount(() => {
  stop();
  cancelVoice();
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
});
</script>
<template>
  <div class="chat-workspace" :class="{ 'has-conversation': character }">
    <aside class="conversation-sidebar">
      <div class="conversation-title">
        <h1>心动对话</h1>
        <span>{{ conversationCharacters.length }}</span>
      </div>
      <p class="muted conversation-hint">那些想说的话，总有人在听。</p>
      <button
        v-for="c in conversationCharacters"
        :key="c.id"
        class="conversation-item"
        :class="{ active: character?.id === c.id }"
        @click="router.push(`/chat/${c.id}`)"
      >
        <img :src="portrait(c.id)" :alt="c.name" />
        <div>
          <strong
            >{{ c.name }} <span class="presence" :class="{ offline: c.online === false }"><b />{{ c.online === false ? '离线' : '在线' }}</span> <i v-if="c.access === 'locked'">他人持有</i
            ><i v-else-if="c.access === 'shared' || c.listing === 'share'">共享</i><i v-else-if="c.progress === 100">专属</i></strong
          >
          <p>
            {{
              c.access === "locked"
                ? "私人伴侣 · 暂不可互动"
                : messages[c.id]?.at(-1)?.text || c.quote
            }}
          </p>
        </div>
      </button>
      <RouterLink to="/" class="find-more"
        ><UiIcon name="compass" :size="17" /> 去遇见更多角色</RouterLink
      >
    </aside>
    <section v-if="character" class="chat-panel" :class="{ 'chat-panel-private': privateTheme }">
      <header class="chat-header">
        <RouterLink
          to="/chat"
          class="icon-button mobile-back"
          aria-label="返回会话列表"
          ><UiIcon name="back" /></RouterLink
        ><img :src="portrait(character.id)" :alt="character.name" />
        <div>
          <h2 class="chat-name-line">
            {{ character.name }}
            <span class="presence" :class="{ offline }"><b />{{ offline ? '离线' : '在线' }}</span>
            <button
              class="progress-badge"
              :class="{ complete: character.progress === 100 }"
              :aria-label="'好感度 ' + formatProgress(character.progress) + '%，查看解锁规则'"
              @click="openDialog('progress', character.id)"
            >
              <UiIcon name="heart" :size="13" />{{ formatProgress(character.progress)
              }}<small>%</small></button
            >
          </h2>
        </div>
        <div class="chat-menu" @keydown.esc="headerMenu = false">
          <button
            class="icon-button"
            aria-label="聊天菜单"
            :aria-expanded="headerMenu"
            @click="headerMenu = !headerMenu"
          >
            <UiIcon name="more" />
          </button>
          <template v-if="headerMenu"
            ><button
              class="menu-dismiss"
              aria-label="关闭聊天菜单"
              @click="headerMenu = false"
            />
            <div class="chat-menu-popover">
              <button
                @click="
                  headerMenu = false;
                  openDialog('detail', character.id);
                "
              >
                <UiIcon name="user" :size="17" />角色资料
              </button>
              <button
                @click="
                  headerMenu = false;
                  openDialog('memory', character.id);
                "
              >
                <UiIcon name="book" :size="17" />共同记忆
              </button>

            </div></template
          >
        </div>
      </header>
      <div
        ref="messageArea"
        class="message-area"
        role="log"
        aria-label="聊天记录"
        aria-live="polite"
      >
        <p class="conversation-date">今天 · 一段属于你的时光</p>
        <div
          v-for="m in conversation"
          :key="m.id"
          class="message-row"
          :class="m.role"
        >
          <img
            v-if="m.role === 'character'"
            class="message-avatar"
            :src="portrait(character.id)"
            :alt="character.name"
          />
          <div class="message-bubble" :class="{
            'photo-state-bubble': m.mediaCard?.kind === 'image' && m.mediaCard.status !== 'ready',
            'photo-state-generating': m.mediaCard?.kind === 'image' && m.mediaCard.status === 'generating',
            'photo-state-locked': m.mediaCard?.kind === 'image' && m.mediaCard.status === 'locked',
          }">
            <div v-if="m.mediaCard?.kind === 'image' && m.mediaCard.status !== 'ready'" class="photo-state-line">
              <div v-if="m.mediaCard.status === 'generating'" class="photo-state-pending" role="status">
                <span class="photo-state-spinner" aria-hidden="true"></span><span>照片生成中…</span>
              </div>
              <div v-else class="photo-state-card">
                <button type="button" class="photo-state-action" :aria-label="m.mediaCard.status === 'failed' ? '重新拍照' : '查看拍摄方案'" :aria-description="m.mediaCard.content" aria-haspopup="dialog" :disabled="offline || !canUseCharacterAction(character, 'image')" @click="openMediaUnlock(m)">
                  <span class="photo-state-placeholder">
                    <UiIcon :name="m.mediaCard.status === 'locked' ? 'image-lock' : 'image'" :size="28" />
                    <span v-if="m.mediaCard.status === 'failed'">重新拍照</span>
                  </span>
                  <span class="photo-state-description">{{ m.mediaCard.content }}</span>
                </button>
                <small v-if="m.mediaCard.status === 'failed'">生成失败，心动券已退回</small>
              </div>
              <time v-if="m.createdAt" class="photo-state-time">{{ new Date(m.createdAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }) }}</time>
            </div>
            <button v-else-if="m.mediaCard?.kind === 'voice' && m.mediaCard.status !== 'ready'" type="button" class="locked-media-card" :aria-label="m.mediaCard.status === 'failed' ? '重新解锁' : '解锁语音'" :disabled="m.mediaCard.status === 'generating' || offline || !canUseCharacterAction(character, 'voice')" @click="openMediaUnlock(m)">
              <div class="media-placeholder"><UiIcon name="mic" :size="28" /><span>▂ ▅ ▃ ▇ ▅ ▂ ▆</span><UiIcon name="lock" :size="16" /></div>
              <small v-if="m.mediaCard.status === 'generating'">正在生成…</small>
              <small v-else-if="m.mediaCard.status === 'failed'">生成失败，心动券已退回</small>
            </button>
            <div v-else-if="m.call" class="call-message-inline">
              <div class="call-message-heading"><UiIcon name="phone" :size="18" /><strong>{{ m.text }}</strong></div>
              <p v-if="m.call.connected" class="call-message-duration" aria-label="通话时长">{{ Math.floor(m.call.seconds / 60).toString().padStart(2, '0') }}:{{ (m.call.seconds % 60).toString().padStart(2, '0') }}</p>
              <button v-if="m.call.connected" class="text-button call-replay" :aria-label="playingId === m.id ? '停止回听' : '回听通话'" @click="playVoice(m)">
                <UiIcon name="speaker" :size="16" />{{ playingId === m.id ? '停止回听' : '回听' }}
              </button>
            </div>
            <template v-else-if="m.voice">
              <div class="voice-message-controls">
              <button
                class="voice-bubble"
                :aria-label="
                  playingId === m.id ? '停止播放语音' : '播放语音消息'
                "
                @click="playVoice(m)"
              >
                <UiIcon name="mic" :size="18" /><span class="voice-wave"
                  >▂ ▅ ▃ ▇ ▅ ▂ ▆ ▃</span
                >
                <strong>{{ m.voice.seconds }}″</strong>
                <small v-if="playingId === m.id">播放中</small>
              </button>
                <button v-if="m.role === 'character'" class="text-button voice-to-text" :aria-expanded="expandedVoiceText.includes(m.id)" @click="toggleVoiceText(m.id)">{{ expandedVoiceText.includes(m.id) ? '收起' : '转文字' }}</button>
              </div>
              <p v-if="m.role === 'character' && expandedVoiceText.includes(m.id)" class="voice-transcript">{{ m.text }}</p>
            </template>
            <p v-else-if="m.text">{{ m.text }}</p>
            <small v-if="m.notice" class="message-fallback">{{
              m.notice
            }}</small>
            <button v-if="m.image" type="button" class="message-photo-button"
              :aria-label="`查看${character.name}的留影`" @click="previewPhoto(m)">
              <img class="message-photo" :src="m.image" alt="" />
            </button>
          </div>
          <UserAvatar v-if="m.role === 'user'" />
        </div>
        <div v-if="!conversation.length" class="chat-welcome">
          <UiIcon name="spark" :size="32" />
          <h3>
            {{ canChat(character) ? "从一句问候开始" : "这位角色已被私人持有" }}
          </h3>
          <p>
            {{
              canChat(character)
                ? character.quote
                : "暂时无法互动，可以向持有人申请购买。"
            }}
          </p>
        </div>
      </div>
      <p v-if="offline && canChat(character) && conversation.some((message) => message.awaitingOnline)" class="offline-hint" role="status">暂时离开一会儿，回来看到就回复你。</p>
      <div v-if="canChat(character)" class="composer">
        <div v-if="replyNotice" class="reply-notice" role="status">
          <span>{{ replyNotice }}</span>
          <button class="text-button" @click="openDialog('buy-tickets')">
            购买心动券
          </button>
          <button
            v-if="!totalQuota"
            class="text-button"
            @click="openDialog('buy-messages')"
          >
            补充聊天额度
          </button>
          <button
            class="icon-button"
            aria-label="收起余额提示"
            @click="replyNotice = ''"
          >
            <UiIcon name="close" :size="14" />
          </button>
        </div>
        <div
          v-if="recording"
          class="recording-status"
          :class="{ cancelling: cancelRecording }"
          role="status"
        >
          <UiIcon :name="cancelRecording ? 'close' : 'mic'" :size="30" />
          <strong
            >{{ cancelRecording ? "松开取消" : "正在说话…" }}
            {{ recordingSeconds }}″</strong
          >
          <span>{{
            cancelRecording ? "移回继续录音" : "松开发送，上滑取消"
          }}</span>
        </div>
        <div class="composer-tools" aria-label="聊天工具栏">
          <button
            v-for="action in chatActions"
            :key="action"
            :disabled="offline"
            :class="{
              'action-locked': !canUseCharacterAction(character, action),
            }"
            @click="openChatAction(action)"
          >
            <UiIcon
              :name="
                canUseCharacterAction(character, action)
                  ? characterActions[action].icon
                  : 'lock'
              "
              :size="18"
            />
            {{ action === "gift" ? "礼物" : characterActions[action].label }}
          </button>
          <button type="button" class="chat-settings-button" aria-label="聊天设置" title="聊天设置" @click="openChatSettings">
            <UiIcon name="settings" :size="20" />
          </button>
        </div>
        <form
          class="message-form wechat-composer"
          @submit.prevent="!voiceInput && send()"
        >
          <button
            type="button"
            class="icon-button input-mode-toggle"
            :aria-label="voiceInput ? '切换文字输入' : '切换语音输入'"
            @click="toggleVoiceInput"
          >
            <UiIcon :name="voiceInput ? 'keyboard' : 'mic'" :size="24" />
          </button>
          <button
            v-if="voiceInput"
            type="button"
            class="hold-to-talk"
            :class="{ recording }"
            :disabled="sending"
            aria-label="按住说话，发送不消耗心动券"
            @pointerdown.prevent="beginVoicePointer"
            @pointermove="moveVoicePointer"
            @pointerup.prevent="finishVoice"
            @pointercancel="cancelVoice"
            @lostpointercapture="cancelVoice"
            @contextmenu.prevent
            @keydown.space.prevent="startVoice"
            @keyup.space.prevent="finishVoice"
            @keydown.enter.prevent="startVoice"
            @keyup.enter.prevent="finishVoice"
            @keydown.esc.prevent="cancelVoice"
            @blur="cancelVoice"
          >
            {{
              sending
                ? "正在回复…"
                : recording
                  ? cancelRecording
                    ? "松开取消"
                    : "松开发送"
                  : "按住说话，发送不消耗心动券"
            }}
          </button>
          <textarea
            v-else
            v-model="draft"
            aria-label="聊天消息"
            :placeholder="'发消息…'"
            rows="1"
            maxlength="1000"
            @keydown.enter.exact="onEnter"
          />
          <button
            class="send-button"
            aria-label="发送消息"
            :disabled="sending || voiceInput || !draft.trim()"
          >
            <UiIcon name="send" :size="19" />
          </button>
        </form>
        <div class="composer-foot">
          <span
            >心动券 {{ account.mediaTickets }} · 今日文字
            {{ account.free + account.memberQuota }} 条
            <span class="desktop-only"
              >· 购买额度 {{ account.purchased }} 条</span
            ></span
          >
        </div>
      </div>
      <div v-else class="access-notice">
        <UiIcon name="lock" />该角色当前不可互动。<RouterLink to="/market"
          >查看角色市场</RouterLink
        >
        <button
          v-if="character.access === 'locked' && character.progress === 100"
          class="text-button"
          @click="openDialog('purchase-request', character.id)"
        >
          申请购买角色
        </button>
      </div>
    </section>
    <section v-else class="chat-placeholder">
      <div class="orbit-logo large">a<span>i</span></div>
      <h2>有些话，想留给特别的人。</h2>
      <p>选择左侧的角色，继续你们的日常。</p>
    </section>
    <aside v-if="character" class="chat-profile">
      <img
        class="profile-art"
        :src="characterCover(character.id)"
        :alt="character.name"
      />
      <h3>{{ character.name }}</h3>
      <p>{{ character.occupation }}</p>
      <blockquote>“{{ character.quote }}”</blockquote>
    </aside>
  </div>
  <ChatPhotoPreview v-model="photoPreviewOpen" :photo="photoPreview" show-album-link />
  <Teleport to="body">
    <dialog ref="chatSettingsDialog" class="chat-settings-dialog" aria-labelledby="chat-settings-title" @click="($event.target === chatSettingsDialog) && chatSettingsDialog?.close()">
      <div v-if="character" class="chat-settings-body">
        <header class="chat-settings-heading">
          <h2 id="chat-settings-title">聊天设置</h2>
          <button type="button" class="icon-button" aria-label="关闭聊天设置" @click="chatSettingsDialog?.close()"><UiIcon name="close" /></button>
        </header>
        <div class="chat-setting-row">
          <span>私密模式<small v-if="!canUseCharacterAction(character, 'advanced')">{{ canChat(character) ? '好感度达到 80% 解锁' : '当前角色暂不可互动' }}</small></span>
          <button type="button" role="switch" class="chat-setting-switch" aria-label="私密模式" :aria-checked="privateTheme" :disabled="!canUseCharacterAction(character, 'advanced')" @click="togglePrivateMode"><i /></button>
        </div>
        <div class="chat-setting-row">
          <span>接收语音消息</span>
          <button type="button" role="switch" class="chat-setting-switch" aria-label="接收语音消息" :aria-checked="account.receiveVoiceMessages" @click="account.receiveVoiceMessages = !account.receiveVoiceMessages"><i /></button>
        </div>
        <div class="chat-setting-row">
          <span>自动解锁语音<small>每条 {{ mediaTicketCosts.voice }} 张心动券</small></span>
          <button type="button" role="switch" class="chat-setting-switch" aria-label="自动解锁语音" :aria-checked="account.autoUnlockVoice" @click="account.autoUnlockVoice = !account.autoUnlockVoice"><i /></button>
        </div>
        <div class="chat-setting-row">
          <span>自动解锁图片<small>每张 {{ mediaTicketCosts.image }} 张心动券</small></span>
          <button type="button" role="switch" class="chat-setting-switch" aria-label="自动解锁图片" :aria-checked="account.autoUnlockImage" @click="account.autoUnlockImage = !account.autoUnlockImage"><i /></button>
        </div>
      </div>
    </dialog>
    <dialog ref="mediaUnlockDialog" class="media-unlock-dialog" aria-labelledby="media-unlock-title" @close="selectedMedia = null" @click="($event.target === mediaUnlockDialog) && mediaUnlockDialog?.close()">
      <div v-if="selectedMedia?.mediaCard" class="media-unlock-body">
        <button class="icon-button unlock-close" aria-label="关闭解锁弹窗" @click="mediaUnlockDialog?.close()">×</button>
        <h2 id="media-unlock-title">解锁{{ selectedMedia.mediaCard.kind === 'voice' ? '语音' : '图片' }}</h2>
        <p>消耗 {{ selectedMedia.mediaCard.cost }} 张心动券 · 可用 {{ account.mediaTickets }} 张</p>
        <p v-if="selectedMedia.mediaCard.status === 'failed'" class="muted">生成失败，心动券已退回，可重新解锁。</p>
        <button v-if="account.mediaTickets < selectedMedia.mediaCard.cost" class="text-button" @click="buyMediaTickets">心动券不足 · 去购买</button>
        <button class="unlock-confirm" :disabled="account.mediaTickets < selectedMedia.mediaCard.cost || offline" @click="confirmMediaUnlock">确认解锁</button>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.chat-panel-private {
  --purple:#f1aac1;
  --surface:#23161f;
  --ui-panel-raised:#301c29;
  --ui-control-border:#654054;
  position:relative;
  isolation:isolate;
  border-color:#503144;
  background:radial-gradient(ellipse at 50% 0%,#532735 0%,transparent 70%),#1d131c;
}
.chat-panel-private::after {
  position:absolute; z-index:1; inset:0; border-radius:inherit;
  box-shadow:inset 0 0 0 1px #ee8db4, inset 0 0 16px #d35b8c54; opacity:.58;
  pointer-events:none; content:"";
  animation:private-frame-breathe 4.6s ease-in-out infinite;
}
.chat-panel-private .chat-header, .chat-panel-private .composer {
  border-color:#553245;
  background:#291923;
}
.chat-panel-private .message-area { scrollbar-color:#6b3a53 transparent; }
.chat-panel-private .conversation-date { color:#b28b9e; }
.chat-panel-private .message-bubble:not(.photo-state-bubble) {
  background:#362130; border-color:#57364b; color:#f5e2eb;
}
.chat-panel-private .message-row.user .message-bubble {
  background:#633650; border-color:#82506a; color:#fff0f5;
}
.chat-panel-private .composer-tools button { color:var(--purple); }
.chat-panel-private .message-form { background:#21151e; border-color:var(--ui-control-border); }
@keyframes private-frame-breathe {
  0%,100% { opacity:.32; }
  50% { opacity:.85; }
}
@media (prefers-reduced-motion:reduce) { .chat-panel-private::after { animation:none; } }

.message-photo-button { display: block; max-width: 100%; padding: 0; border: 0; border-radius: 10px; background: transparent; }
.message-photo-button:focus-visible { outline: 2px solid var(--purple); outline-offset: 3px; }
.voice-message-controls { display: flex; align-items: center; gap: 12px; }
.voice-to-text { flex-shrink: 0; font-size: 11px; white-space: nowrap; }
.voice-transcript { margin-top: 12px; padding-top: 10px; border-top: 1px solid #ffffff14; }
.locked-media-card { display: grid; gap: 8px; min-width: 180px; padding: 0; border: 0; background: transparent; color: inherit; cursor: pointer; }
.media-unlock-dialog { width: min(360px, calc(100vw - 32px)); padding: 0; border: 1px solid #574661; border-radius: 18px; background: #211b29; color: #eee5f5; }
.media-unlock-dialog::backdrop { background: #08060cb3; backdrop-filter: blur(4px); }
.media-unlock-body { position: relative; padding: 26px; display: grid; gap: 12px; }
.media-unlock-body h2, .media-unlock-body p { margin: 0; }
.media-unlock-body h2 { font-size: 20px; margin-bottom: 8px; }
.unlock-close { position: absolute; top: 8px; right: 8px; }
.unlock-confirm { padding: 12px; margin-top: 8px; border: 0; border-radius: 10px; background: #ad88cc; color: #201527; font: inherit; cursor: pointer; }
.unlock-confirm:disabled { opacity: .4; cursor: not-allowed; }
.locked-media-card > small { color: var(--muted); }
.media-placeholder { display: flex; gap: 12px; align-items: center; color: #b7a2c7; padding: 14px; border-radius: 12px; background: linear-gradient(130deg, #393043, #26212f); }
.message-bubble.photo-state-bubble { min-width: 0; padding: 10px 13px; border-radius: 3px 12px 12px; background: var(--ui-panel-raised); border-color: var(--ui-control-border); }
.message-bubble:is(.photo-state-generating, .photo-state-locked) {
  display: grid; width: 195px; aspect-ratio: 3 / 4; padding: 0;
  background: linear-gradient(145deg, var(--ui-panel-raised), var(--surface));
}
.photo-state-line { display: flex; align-items: flex-end; gap: 9px; position: relative; }
.photo-state-card { display: grid; gap: 6px; width: 180px; min-width: 0; }
.photo-state-card small, .photo-state-time { color: var(--muted); }
.photo-state-action { display: grid; gap: 6px; min-width: 0; padding: 0; border: 0; border-radius: 10px; background: transparent; color: inherit; text-align: start; }
.photo-state-action:focus-visible { outline: 2px solid var(--purple); outline-offset: 3px; }
.photo-state-placeholder {
  display: flex; align-items: center; justify-content: center; gap: 10px; min-height: 110px; padding: 12px;
  border-radius: 10px; background: linear-gradient(130deg, #393043, #26212f); color: #c5afd5; font-size: 12px;
}
.photo-state-placeholder svg { flex: none; }
.photo-state-bubble:not(.photo-state-locked) .photo-state-action:enabled:hover .photo-state-placeholder { background: linear-gradient(130deg, #43374f, #302839); }
.photo-state-description {
  display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2;
  overflow-wrap: anywhere; font-size: 12px; line-height: 1.5;
}
.photo-state-locked .photo-state-card, .photo-state-locked .photo-state-action { width: 100%; height: 100%; }
.photo-state-locked .photo-state-action { position: relative; border-radius: inherit; }
.photo-state-locked .photo-state-action:enabled:hover { background: rgb(184 160 238 / 8%); }
.photo-state-locked .photo-state-placeholder { min-height: 0; padding: 0; background: transparent; }
.photo-state-locked .photo-state-description { position: absolute; inset-inline: 12px; inset-block-end: 30px; }
.photo-state-pending {
  display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 100%;
  padding: 12px; color: var(--text); font-size: 13px; line-height: 1.5;
}
.photo-state-spinner {
  flex: none; width: 16px; height: 16px; border: 2px solid var(--ui-control-border);
  border-block-start-color: var(--purple); border-radius: 50%; animation: photo-state-spin .8s linear infinite;
}
.photo-state-time { flex: none; font-size: 11px; line-height: 1; font-variant-numeric: tabular-nums; }
.photo-state-bubble:is(.photo-state-generating, .photo-state-locked) .photo-state-time {
  position: absolute; inset-inline-end: 5px; inset-block-end: 5px; padding: 4px 7px; pointer-events: none;
}
@keyframes photo-state-spin { to { transform: rotate(1turn); } }
@media (prefers-reduced-motion: reduce) { .photo-state-spinner { animation: none; } }
.presence {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: #91bca5;
  font-size: 11px;
  font-weight: 400;
}
.presence b {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}
.presence.offline { color: var(--muted, #938b9d); }
.offline-hint {
  flex-shrink: 0;
  margin: 0;
  padding: 8px 12px;
  color: var(--muted, #938b9d);
  font-size: 12px;
  text-align: center;
}
.call-message-inline { display: flex; align-items: center; gap: 10px; white-space: nowrap; }
.call-message-heading, .call-replay { display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; }
.call-message-heading strong { font-size: 13px; font-weight: 500; }
.call-message-duration { margin: 0; font-size: 12px; opacity: .75; font-variant-numeric: tabular-nums; }
.call-replay { margin: 0; font-size: 12px; }

.chat-settings-dialog { width: min(380px, calc(100vw - 32px)); padding: 0; border: 1px solid #574661; border-radius: 18px; background: #211b29; color: #eee5f5; max-height: calc(100dvh - 32px); overflow-y: auto; }
.chat-settings-dialog::backdrop { background: #08060cb3; backdrop-filter: blur(4px); }
.chat-settings-body { padding: 20px 24px; }
.chat-settings-heading { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 8px; }
.chat-settings-heading h2 { margin: 0; font-size: 18px; }
.chat-settings-heading .icon-button { flex-shrink: 0; }
.chat-setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 18px 0;
  border-bottom: 1px solid #ffffff12;
}
.chat-setting-row:last-child { border-bottom: 0; }
.chat-setting-row > span { font-size: 14px; }
.chat-setting-row small { display: block; margin-top: 6px; font-size: 12px; color: var(--muted); line-height: 1.5; }
.chat-setting-switch {
  display: block;
  padding: 3px;
  width: 42px;
  height: 24px;
  flex: 0 0 42px;
  border: 0;
  border-radius: 20px;
  background: #55485e;
  cursor: pointer;
}
.chat-setting-switch i {
  display: block;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #ddd2e5;
  transition: transform 0.18s;
}
.chat-setting-switch[aria-checked="true"] {
  background: #a780d0;
}
.chat-setting-switch[aria-checked="true"] i {
  transform: translateX(18px);
  background: white;
}
.chat-setting-switch:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.chat-name-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
}
.progress-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border: 1px solid #735584;
  border-radius: 20px;
  background: #36263f;
  color: #e0b8f1;
  font-size: 12px;
  line-height: 1;
}
.progress-badge small {
  font-size: 9px;
  opacity: 0.7;
}
.progress-badge.complete {
  color: #f4d3a2;
  background: #3d3024;
  border-color: #806442;
}
.chat-menu {
  position: relative;
  margin-left: auto;
  flex-shrink: 0;
}
.menu-dismiss {
  position: fixed;
  inset: 0;
  z-index: 9;
  cursor: default;
}
.chat-menu-popover {
  position: absolute;
  right: 0;
  top: 38px;
  width: 160px;
  padding: 6px;
  background: #292030;
  border: 1px solid #52405f;
  border-radius: 12px;
  box-shadow: 0 10px 35px #0006;
  z-index: 10;
}
.chat-menu-popover button {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 12px;
  text-align: left;
  font-size: 13px;
  border-radius: 7px;
}
.chat-menu-popover button:hover {
  background: #40304c;
}

.voice-bubble {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 36px;
  color: inherit;
}
.voice-wave {
  letter-spacing: 2px;
  color: var(--purple);
}
.voice-bubble small {
  font-size: 10px;
  opacity: 0.7;
}
.message-fallback {
  display: block;
  color: var(--muted);
  font-size: 10px;
  margin-top: 8px;
}
.reply-notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding: 10px 12px;
  margin-bottom: 10px;
  background: #302538;
  border-radius: 10px;
  font-size: 12px;
}
.wechat-composer {
  align-items: center;
  border: 0;
  background: transparent;
  padding: 0;
  gap: 10px;
}
.wechat-composer textarea,
.hold-to-talk {
  min-width: 0;
  flex: 1;
  min-height: 42px;
  border: 1px solid #463651;
  border-radius: 8px;
  background: #28202f;
  color: var(--text);
}
.wechat-composer textarea {
  padding: 10px 12px;
  line-height: 22px;
}
.hold-to-talk {
  font-size: 14px;
  font-weight: 600;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
.hold-to-talk.recording {
  background: #51405f;
}
.recording-status {
  position: absolute;
  bottom: 100%;
  left: 50%;
  transform: translateX(-50%);
  margin-bottom: 20px;
  width: 210px;
  display: grid;
  justify-items: center;
  gap: 12px;
  padding: 24px 16px;
  background: #473653;
  border: 1px solid #8b6fa0;
  border-radius: 18px;
  box-shadow: 0 8px 32px #0005;
  pointer-events: none;
  z-index: 3;
}
.recording-status span {
  font-size: 12px;
}
.recording-status.cancelling {
  background: #713d52;
  border-color: #b67385;
}
.composer {
  position: relative;
}
.composer-tools {
  flex-wrap: nowrap;
  gap: 12px;
  overflow-x: auto;
  margin-bottom: 10px;
}
.composer-tools > button {
  flex-shrink: 0;
  white-space: nowrap;
}
.composer-tools > .chat-settings-button { margin-left: auto; min-width: 36px; min-height: 36px; justify-content: center; }
.message-form > .icon-button {
  flex-shrink: 0;
}
@media (max-width: 600px) {
  .voice-bubble {
    gap: 8px;
  }
  .voice-wave {
    letter-spacing: 0;
  }
}
</style>
