<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { useReplyPlayback } from '@client/composables/useReplyPlayback';
import ClientButton from '@client/components/ClientButton.vue';
import ClientChoiceGroup from '@client/components/ClientChoiceGroup.vue';
import ClientInfiniteScroll from '@client/components/ClientInfiniteScroll.vue';
import ClientMessageDialog from '@client/components/ClientMessageDialog.vue';
import ClientToast from '@client/components/ClientToast.vue';
import ClientDialog from '@client/components/ClientDialog.vue';
import ClientInput from '@client/components/ClientInput.vue';
import ClientImagePicker from '@client/components/ClientImagePicker.vue';
import ClientPagination from '@client/components/ClientPagination.vue';
import ClientPopover from '@client/components/ClientPopover.vue';
import ClientQuantityStepper from '@client/components/ClientQuantityStepper.vue';
import ClientSelect from '@client/components/ClientSelect.vue';
import ClientSegmentedControl from '@client/components/ClientSegmentedControl.vue';
import ClientSwitch from '@client/components/ClientSwitch.vue';
import ClientTabs from '@client/components/ClientTabs.vue';
import EmailInput from '@client/components/EmailInput.vue';
import PasswordInput from '@client/components/PasswordInput.vue';
import RuleHint from '@client/components/RuleHint.vue';
import UiIcon from '@client/components/UiIcon.vue';

const sections = [
  { id: 'foundation', label: '颜色与文字' }, { id: 'actions', label: '按钮与图标' },
  { id: 'forms', label: '表单控件' }, { id: 'states', label: '标签与反馈' },
  { id: 'navigation', label: '选项卡与分页' }, { id: 'cards', label: '卡片与媒体' },
  { id: 'chat', label: '聊天组件' }, { id: 'overlays', label: '弹窗与抽屉' }, { id: 'scroll-load', label: '滚动加载' },
];
const colors = [
  { label: '背景', token: '--bg', hex: '#111114' }, { label: '面板', token: '--surface', hex: '#19191E' },
  { label: '浮层', token: '--ui-panel-raised', hex: '#24202C' }, { label: '主色', token: '--purple', hex: '#B8A0EE' },
  { label: '会员色', token: '--gold', hex: '#E2C296' }, { label: '正文', token: '--text', hex: '#EEEAF3' },
];
const languages = [{ value: 'zh-CN', label: '简体中文' }, { value: 'zh-TW', label: '繁體中文' },
  { value: 'en', label: 'English' }, { value: 'ja', label: '日本語' }, { value: 'ko', label: '한국어' }];
const tabs = [{ value: 'bag', label: '我的背包' }, { value: 'characters', label: '私人伴侣' }, { value: 'album', label: '心动相册' }];
const rankingOptions = [{ value:'characters',label:'角色人气榜',icon:'heart' },{ value:'users',label:'用户攻略榜',icon:'trophy' }];
const rankingPeriods = [{value:'day',label:'日榜'},{value:'week',label:'周榜'},{value:'month',label:'月榜'},{value:'all',label:'总榜'}];
const messages = ref([{ id: 0, mine: false, text: '今天路过面包店，闻到了你上次提到的桂花香。' }]);
const portrait = import.meta.env.BASE_URL + 'portraits/lin.png';
const nickname = ref('林间');
const signature = ref('今天的日落很漂亮。');
const email = ref('');
const password = ref('');
const quantity = ref(10);
const stepperQuantity = ref(1);
const language = ref('zh-CN');
const acceptVoice = ref(true);
const autoImage = ref(false);
const files = ref<File[]>([]);
const currentTab = ref('bag');
const currentRanking = ref('characters');
const currentPeriod = ref('all');
const currentPage = ref(1);
const showModal = ref(false);
const showBodyOnly = ref(false);
const showDrawer = ref(false);
const showUnlock = ref(false);
const showGift = ref(false);
const giftConfirmOpen = ref(false);
const giftAnchor = ref<HTMLElement>();
const giftAction = ref<'send' | 'buy'>('send');
const privateMode = ref(false);
const autoVoice = ref(false);
const mediaKind = ref<'图片' | '语音'>('语音');
const draft = ref('');
const sampleReplies = [
  { text: '刚好想到一件想跟你说的小事。', offsetMs: 0 },
  { text: '今天有个客人把买来的书留在店里，说想让下个人也有个惊喜。', offsetMs: 1500 },
  { text: '我把它放在了窗边。', offsetMs: 2600 },
] as const;
const { playing: replyPlaying, play: playReply } = useReplyPlayback(text => {
  messages.value.push({ id: messages.value.length, mine: false, text });
});
const status = ref('');
const toast = ref<InstanceType<typeof ClientToast>>();
const messageDialog = ref<InstanceType<typeof ClientMessageDialog>>();
const listCount = ref(6);
const form = ref<HTMLFormElement>();
const validateForm = ref(false);
const formEmail = ref('');
const contact = ref('');
const topics = ref<string[]>([]);
const contactOptions = [{ value: 'email', label: '邮件' }, { value: 'site', label: '站内消息' }];
const topicOptions = [{ value: 'chat', label: '日常聊天' }, { value: 'photo', label: '照片' }, { value: 'voice', label: '语音' }];
const formErrors = computed(() => {
  if (!validateForm.value) return {};
  const address = formEmail.value.trim();
  return {
    email: !address ? '请输入邮箱' : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ? '请输入有效的邮箱地址' : undefined,
    contact: contact.value ? undefined : '请选择一种通知方式',
    topics: topics.value.length === 0 ? '请至少选择一项' : topics.value.length > 2 ? '最多选择两项' : undefined,
  };
});

// 校验失败时聚焦第一个错误字段，成功时仅展示本地提示。
async function submitForm() {
  validateForm.value = true;
  if (Object.values(formErrors.value).some(Boolean)) {
    await nextTick();
    form.value?.querySelector<HTMLElement>('[aria-invalid="true"]:not([disabled])')?.focus();
    return;
  }
  toast.value?.show('表单验证通过', 'success');
}

// 清除示例表单的内容和错误。
function resetForm() {
  validateForm.value = false;
  formEmail.value = '';
  contact.value = '';
  topics.value = [];
}

// 模拟短暂的异步保存，演示按钮自动进入和退出加载态。
async function saveExample() {
  await new Promise(resolve => setTimeout(resolve, 1400));
  toast.value?.show('保存成功', 'success');
}

// 演示确认弹窗的返回值。
async function confirmExample() {
  const result = await messageDialog.value?.confirm('确定清除示例草稿吗？');
  toast.value?.show(result ? '已确认' : '已取消');
}

// 演示输入弹窗的返回值。
async function promptExample() {
  const result = await messageDialog.value?.prompt('输入新的昵称', nickname.value);
  if (result != null) toast.value?.show(result ? '输入的昵称：' + result : '已提交空内容');
}

// 加载示例列表的下一批项目。
async function loadExample() {
  await new Promise(resolve => setTimeout(resolve, 450));
  listCount.value = Math.min(24, listCount.value + 6);
}

// 在示例里展示操作反馈。
function acknowledge(message: string) { status.value = message; }

// 演示以当前按钮为锚点的礼物确认气泡。
function openGiftConfirm(action: 'send' | 'buy', event: MouseEvent) {
  if (!(event.currentTarget instanceof HTMLElement)) return;
  if (giftConfirmOpen.value && giftAnchor.value === event.currentTarget) {
    giftConfirmOpen.value = false;
    return;
  }
  giftAction.value = action;
  giftAnchor.value = event.currentTarget;
  giftConfirmOpen.value = true;
}

// 演示礼物操作完成后的页面反馈。
function confirmGiftExample() {
  giftConfirmOpen.value = false;
  if (giftAction.value === 'send') showGift.value = false;
  else toast.value?.show('购买成功', 'success');
}

// 为截图选择器预填本地示例，用户开始选图后不覆盖其选择。
onMounted(async () => {
  const initial = files.value;
  const screenshot = await fetch(import.meta.env.BASE_URL + 'examples/feedback-chat.jpg')
    .then(response => response.ok ? response.blob() : undefined)
    .catch(() => undefined);
  if (screenshot && files.value === initial) files.value = [new File([screenshot], '聊天截图.jpg', { type: 'image/jpeg' })];
});

// 将本地示例消息加入预览，不发起真实对话。
function sendMessage() {
  const text = draft.value.trim();
  if (!text || replyPlaying.value) return;
  messages.value.push({ id: messages.value.length, mine: true, text });
  draft.value = '';
  playReply(sampleReplies);
}

// 打开语音或图片的解锁预览。
function unlock(kind: '图片' | '语音') { mediaKind.value = kind; showUnlock.value = true; }
</script>

<template>
  <div class="ui-gallery">
    <a class="skip-link" href="#ui-main">跳到组件内容</a>
    <header class="gallery-header">
      <div><span class="gallery-wordmark">aip</span><span class="gallery-header-label">设计规范 / 客户端</span></div>
      <a class="ui-button ui-button-text" href="./">客户端首页 <UiIcon name="arrow" :size="16" /></a>
    </header>
    <div class="gallery-layout">
      <aside class="gallery-sidebar">
        <nav aria-label="组件目录" class="gallery-nav">
          <a v-for="(section, index) in sections" :key="section.id" :href="`#${section.id}`"><small>{{ String(index + 1).padStart(2, '0') }}</small>{{ section.label }}</a>
        </nav>
      </aside>
      <main id="ui-main" class="gallery-main">
        <div class="gallery-hero">
          <span class="ui-tag ui-tone-accent"><UiIcon name="spark" :size="15" /> AIP 组件库</span>
          <h1>客户端 UI 组件</h1>
          <p>从表单、弹窗到聊天气泡。电脑和手机使用同一套组件。</p>
        </div>

        <section id="foundation" class="gallery-section">
          <h2>01 颜色与文字</h2>
          <div class="ui-panel ui-stack">
            <ul class="palette">
              <li v-for="color in colors" :key="color.token"><div class="swatch" :style="{ background: `var(${color.token})` }"></div><strong>{{ color.label }}</strong><small>{{ color.hex }}</small></li>
            </ul>
            <div class="typography"><strong>页面标题</strong><strong>区块标题</strong><strong>卡片标题</strong><span>正文用于呈现主要信息。</span><small>辅助文字用于提示规则和状态。</small></div>
          </div>
        </section>

        <section id="actions" class="gallery-section">
          <h2>02 按钮与图标</h2>
          <div class="ui-panel ui-stack">
            <div class="ui-row">
              <button class="ui-button ui-button-primary" @click="acknowledge('已触发主要操作')">主要操作</button>
              <button class="ui-button" @click="acknowledge('已触发次要操作')">次要操作</button>
              <button class="ui-button ui-button-gold" @click="acknowledge('已触发会员操作')"><UiIcon name="crown" :size="17" />会员操作</button>
              <button class="ui-button ui-button-danger" @click="acknowledge('已触发危险操作示例')">危险操作</button>
              <button class="ui-button" disabled>不可操作</button>
              <button class="ui-button ui-button-text" @click="acknowledge('已触发文字操作')">文字操作 <UiIcon name="arrow" :size="16" /></button>
              <button class="ui-button ui-button-icon" aria-label="聊天设置" @click="showDrawer = true"><UiIcon name="settings" /></button>
            </div>
            <div class="ui-row">
              <ClientButton size="small" :action="() => acknowledge('已点击小号按钮')">小号</ClientButton>
              <ClientButton size="medium" :action="() => acknowledge('已点击中号按钮')">中号</ClientButton>
              <ClientButton size="large" :action="() => acknowledge('已点击大号按钮')">大号</ClientButton>
              <ClientButton variant="primary" :action="saveExample">异步保存<template #loading>保存中…</template></ClientButton>
            </div>
            <span class="gallery-muted" role="status">{{ status }}</span>
          </div>
        </section>

        <section id="forms" class="gallery-section">
          <h2>03 表单控件</h2>
          <div class="ui-panel ui-stack">
            <div class="gallery-columns">
              <label class="ui-field"><span>普通输入</span><ClientInput v-model="nickname" icon="user" autocomplete="off" placeholder="请输入昵称" /></label>
              <label class="ui-field"><span>数字输入</span><ClientInput v-model="quantity" type="number" min="1" inputmode="numeric" /></label>
              <div class="ui-field"><span>数量步进器</span><ClientQuantityStepper v-model="stepperQuantity" :max="100" /></div>
              <div class="ui-field"><label for="email">邮箱</label><EmailInput id="email" v-model="email" placeholder="name@example.com" /></div>
              <div class="ui-field"><label for="password">密码</label><PasswordInput id="password" v-model="password" placeholder="输入密码" autocomplete="new-password" /></div>
              <div class="ui-field"><label for="gallery-language">选择语言</label><ClientSelect id="gallery-language" v-model="language" icon="compass" label="选择语言" :options="languages" /></div>

            </div>
            <label class="ui-field"><span>多行文本</span><textarea v-model="signature" rows="2" /></label>
            <ClientSwitch v-model="acceptVoice" label="接收语音消息" />
            <ClientSwitch v-model="autoImage" label="自动解锁图片" />
            <div id="screenshots" class="ui-field">
              <label for="gallery-files">截图上传</label>
              <ClientImagePicker id="gallery-files" v-model="files" label="添加截图" :max-files="3" :max-size-mb="2" />
            </div>
          </div>
          <form ref="form" class="ui-panel ui-stack form-example" novalidate @submit.prevent="submitForm" @reset.prevent="resetForm">
            <h3>单选、多选与表单验证</h3>
            <div class="ui-field">
              <label for="demo-form-email">邮箱 <span class="ui-required" aria-hidden="true">*</span></label>
              <EmailInput id="demo-form-email" v-model="formEmail" placeholder="name@example.com" required
                :aria-invalid="!!formErrors.email" :aria-describedby="formErrors.email ? 'demo-form-email-error' : undefined" />
              <p v-if="formErrors.email" id="demo-form-email-error" class="ui-field-error" role="alert">{{ formErrors.email }}</p>
            </div>
            <ClientChoiceGroup v-model="contact" label="通知方式（单选）" :options="contactOptions" :error="formErrors.contact" required />
            <ClientChoiceGroup v-model="topics" label="关注内容（多选）" :options="topicOptions" hint="请选择 1–2 项" :error="formErrors.topics" required />
            <div class="ui-row">
              <ClientButton type="submit" variant="primary">提交验证</ClientButton>
              <ClientButton type="reset">重置</ClientButton>
            </div>
          </form>

        </section>

        <section id="states" class="gallery-section">
          <h2>04 标签与反馈</h2>
          <div class="ui-panel ui-stack">
            <div class="ui-row"><span class="ui-tag">默认</span><span class="ui-tag ui-tone-success">已完成</span><span class="ui-tag ui-tone-gold">PLUS ×5</span><span class="ui-tag ui-tone-accent"><UiIcon name="heart" :size="14" />81.0%</span><span class="ui-tag ui-tone-success">● 在线</span><span class="ui-tag ui-tone-muted">● 离线</span></div>
            <div class="gallery-columns">
              <div class="ui-panel ui-empty"><UiIcon name="image" :size="26" /><strong>还没有心动瞬间</strong><p>去和 TA 留下一张照片吧。</p></div>
              <div class="ui-stack"><p class="ui-notice">正在准备，请稍候…</p><p class="ui-notice ui-tone-danger">暂时没能完成，请稍后重试。</p><p class="ui-notice ui-tone-success">保存成功</p></div>
            </div>
          </div>
        </section>

        <section id="navigation" class="gallery-section">
          <h2>05 选项卡与分页</h2>
          <div class="ui-panel ui-stack">
            <ClientTabs v-model="currentTab" label="个人中心" :options="tabs" v-slot="{ value }">
              <span class="gallery-muted">{{ tabs.find(tab => tab.value === value)?.label }} · 第 {{ currentPage }} 页</span>
            </ClientTabs>
            <ClientSegmentedControl v-model="currentRanking" label="选择榜单" :options="rankingOptions" />
            <ClientSegmentedControl v-model="currentPeriod" label="选择榜单周期" :options="rankingPeriods" variant="plain" size="small" />
            <ClientPagination v-model="currentPage" :total-pages="5" />
          </div>
        </section>

        <section id="cards" class="gallery-section">
          <h2>06 卡片与媒体</h2>
          <div class="gallery-columns">
            <article class="ui-panel ui-stack"><div class="ui-row"><UiIcon name="spark" :size="18" /><strong>心动券</strong><RuleHint label="心动券">用于解锁图片、语音等内容。</RuleHint></div><span class="asset-value">10 <small>张</small></span><button class="ui-button ui-button-text asset-action" @click="unlock('图片')">查看使用示例 <UiIcon name="arrow" :size="16" /></button></article>
            <article class="ui-panel ui-row role-preview"><div class="ui-media"><img :src="portrait" alt="林间的角色封面" loading="lazy" /></div><div class="ui-stack"><div class="ui-avatar" aria-label="林间头像"><img :src="portrait" alt="" loading="lazy" /></div><strong>林间</strong><span class="gallery-muted">独立书店店主</span><span class="ui-tag ui-tone-accent"><UiIcon name="heart" :size="14" />81.0%</span></div></article>
          </div>
        </section>

        <section id="chat" class="gallery-section">
          <h2>07 聊天组件</h2>
          <p class="gallery-muted">发送一条消息，体验示例回复依次出现。</p>
          <div class="ui-panel ui-stack chat-demo">
            <div class="ui-stack" aria-live="polite"><div v-for="message in messages" :key="message.id" class="chat-bubble" :class="{ mine: message.mine }">{{ message.text }}</div></div>
            <p v-if="replyPlaying" class="chat-typing gallery-muted" role="status">正在输入…</p>
            <div class="ui-row">
              <button class="ui-button chat-media" aria-label="解锁语音" @click="unlock('语音')"><UiIcon name="mic" :size="17" /><UiIcon name="voice-wave" :size="23" /><UiIcon name="lock" :size="14" /></button>
              <button class="ui-button chat-media" aria-label="解锁图片" @click="unlock('图片')"><UiIcon name="image" :size="21" /><UiIcon name="lock" :size="14" /></button>
            </div>
            <div class="ui-row"><button class="ui-button ui-button-text" @click="showGift = true"><UiIcon name="gift" :size="16" />礼物</button><button class="ui-button ui-button-text" @click="unlock('图片')"><UiIcon name="image" :size="16" />拍照</button><button class="ui-button ui-button-text" @click="showDrawer = true"><UiIcon name="settings" :size="16" />设置</button></div>
            <form class="chat-demo-input ui-field" @submit.prevent="sendMessage"><input v-model="draft" aria-label="消息" maxlength="240" placeholder="发消息…" /><button class="ui-button ui-button-primary ui-button-icon" aria-label="发送" :disabled="replyPlaying || !draft.trim()"><UiIcon name="send" :size="18" /></button></form>
          </div>
        </section>

        <section id="overlays" class="gallery-section">
          <h2>08 弹窗与抽屉</h2>
          <div class="ui-panel ui-row"><button class="ui-button ui-button-primary" @click="showModal = true">打开弹窗</button><button class="ui-button" @click="showDrawer = true">打开设置抽屉</button><button class="ui-button" @click="unlock('语音')">打开解锁弹窗</button><button class="ui-button" @click="showBodyOnly = true">打开纯内容弹窗</button></div>
          <div class="ui-panel ui-stack dialog-examples">
            <strong>Toast 样式</strong>
            <div class="ui-row">
              <ClientToast :preview="{ text: '有一条新消息', tone: 'info' }" />
              <ClientToast :preview="{ text: '保存成功', tone: 'success' }" />
              <ClientToast :preview="{ text: '暂时没能完成，请稍后重试', tone: 'error' }" />
            </div>
          </div>
          <div class="ui-panel ui-row dialog-examples">
            <ClientButton :action="() => messageDialog?.alert('设置已保存。')">Alert</ClientButton>
            <ClientButton :action="confirmExample">Confirm</ClientButton>
            <ClientButton :action="promptExample">Prompt</ClientButton>
            <ClientButton @click="showGift = true">Popover 气泡确认</ClientButton>
          </div>

        </section>
        <section id="scroll-load" class="gallery-section">
          <h2>09 滚动加载</h2>
          <div class="ui-panel scroll-demo ui-scrollbar" role="region" aria-label="滚动加载示例" tabindex="0">
            <ClientInfiniteScroll :load="loadExample" :finished="listCount >= 24">
              <ol class="scroll-items">
                <li v-for="number in listCount" :key="number">示例列表项 {{ number }}</li>
              </ol>
            </ClientInfiniteScroll>
          </div>
        </section>

      </main>
    </div>
    <ClientToast ref="toast" />
    <ClientMessageDialog ref="messageDialog" />
    <ClientDialog v-model="showModal" title="选择语言">
      <div class="ui-field"><label for="dialog-language">界面和聊天语言</label><ClientSelect id="dialog-language" v-model="language" label="选择语言" :options="languages" /></div>
      <template #footer><button class="ui-button ui-button-primary" @click="showModal = false">完成</button></template>
    </ClientDialog>
    <ClientDialog v-model="showDrawer" title="聊天设置" drawer>
      <div class="ui-stack"><ClientSwitch v-model="privateMode" label="私密模式" /><ClientSwitch v-model="acceptVoice" label="接收语音消息" /><ClientSwitch v-model="autoVoice" label="自动解锁语音" :disabled="!acceptVoice" /><ClientSwitch v-model="autoImage" label="自动解锁图片" /></div>
      <template #footer><ClientButton block variant="primary" :action="() => { showDrawer = false; }">完成</ClientButton></template>
    </ClientDialog>
    <ClientDialog v-model="showBodyOnly" title="纯内容弹窗" hide-header>
      <p>这个弹窗没有头部和底部，右上角仍可关闭。</p>
    </ClientDialog>
    <ClientDialog v-model="showGift" title="送礼物" @closed="giftConfirmOpen = false">
      <p class="ui-notice">☕ 暖心咖啡</p>
      <template #footer>
        <ClientButton variant="primary" aria-haspopup="dialog" :aria-expanded="giftConfirmOpen && giftAction === 'send'"
          @click="openGiftConfirm('send', $event)">送出礼物</ClientButton>
        <ClientButton aria-haspopup="dialog" :aria-expanded="giftConfirmOpen && giftAction === 'buy'"
          @click="openGiftConfirm('buy', $event)">仅购买 · 20 星币</ClientButton>
        <ClientPopover v-model="giftConfirmOpen" :anchor="giftAnchor" :title="giftAction === 'send' ? '送出「暖心咖啡」' : '购买「暖心咖啡」'">
          <div class="ui-stack gift-confirm-example">
            <p v-if="giftAction === 'send'">使用背包里的 1 件礼物。</p>
            <div v-else class="gift-example-total"><span>合计</span><strong>20 星币</strong></div>
            <div class="ui-row gift-example-actions">
              <ClientButton size="small" @click="giftConfirmOpen = false">取消</ClientButton>
              <ClientButton size="small" variant="primary" @click="confirmGiftExample">{{ giftAction === 'send' ? '确认送出' : '确认购买' }}</ClientButton>
            </div>
          </div>
        </ClientPopover>
      </template>
    </ClientDialog>
    <ClientDialog v-model="showUnlock" :title="`解锁${mediaKind}`">
      <p class="gallery-muted">消耗 1 张心动券 · 可用 8 张</p>
      <template #footer><button class="ui-button" @click="showUnlock = false">取消</button><button class="ui-button ui-button-primary" @click="showUnlock = false; acknowledge('已完成解锁示例')">解锁</button></template>
    </ClientDialog>
  </div>
</template>

<style scoped>
.ui-gallery { min-height: 100vh; min-height: 100dvh; background: radial-gradient(ellipse at 70% 0%, #282033, transparent 35%), var(--bg); }
.skip-link { position: fixed; z-index: 2; top: 8px; left: 8px; transform: translateY(-150%); padding: 8px 12px; background: var(--ui-panel-raised); }
.skip-link:focus { transform: none; }
.gallery-header { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px max(16px, calc((100% - 1120px) / 2)); border-bottom: 1px solid var(--border); background: #151318; }
.gallery-header > div { display: flex; gap: 12px; align-items: center; }
.gallery-header-label, .gallery-muted, .gallery-hero p { color: var(--muted); }
.gallery-wordmark { font-size: 24px; font-weight: 750; letter-spacing: .05em; }
.gallery-layout { width: min(1120px, 100%); margin: 0 auto; display: grid; grid-template-columns: 177px minmax(0, 1fr); gap: 28px; padding: 30px 16px 54px; }
.gallery-sidebar { align-self: start; position: sticky; top: 20px; }
.gallery-nav { display: grid; gap: 5px; }
.gallery-nav a { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 7px; color: var(--muted); }
.gallery-nav a:hover, .gallery-nav a:focus, .gallery-nav small { color: var(--purple); }
.gallery-nav a:hover { background: var(--ui-panel-raised); }
.gallery-hero { padding: 20px 0 14px; }
.gallery-hero h1 { margin: 8px 0 0; font-size: clamp(26px, 5vw, 42px); line-height: 1.2; }
.gallery-hero p { margin: 12px 0 0; }
.gallery-section { margin-top: 28px; scroll-margin-top: 16px; }
.gallery-section h2 { font-size: 18px; margin: 0 0 10px; }
.gallery-columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.palette { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; padding: 0; margin: 0; list-style: none; }
.palette strong, .palette small, .typography > * { display: block; }
.palette small, .typography small { color: var(--muted); }
.swatch { height: 50px; border: 1px solid #584b60; border-radius: 8px; margin-bottom: 5px; }
.typography { border-top: 1px solid var(--border); padding-top: 10px; }
.typography > :first-child, .asset-value { font-size: 26px; }
.typography > :nth-child(2) { font-size: 19px; }
.asset-value small { font-size: 14px; color: var(--muted); }
.asset-action { justify-self: start; }
.form-example { margin-top: 12px; }
.form-example h3 { margin: 0; font-size: 16px; }
.role-preview { align-items: center; gap: 16px; }
.chat-demo { max-width: 640px; }
.chat-typing { margin: 0; font-size: 13px; }
.chat-bubble { width: fit-content; max-width: 90%; border-radius: 10px 10px 10px 2px; padding: 10px 14px; background: var(--ui-panel-raised); overflow-wrap: anywhere; }
.chat-bubble.mine { justify-self: end; background: #503d63; border-radius: 10px 10px 2px 10px; }
.chat-media { color: var(--purple); }
.chat-demo-input { grid-template-columns: minmax(0, 1fr) auto; }
@media (max-width: 767px) {
  .gallery-header { padding-top: calc(12px + env(safe-area-inset-top, 0px)); }
  .gallery-layout {
    grid-template-columns: minmax(0, 1fr); padding-top: 14px;
    padding-bottom: calc(24px + env(safe-area-inset-bottom, 0px)); gap: 8px;
  }
  .gallery-sidebar { position: static; }
  .gallery-nav { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px; }
  .gallery-nav a { min-height: 42px; padding: 5px 8px; }
  .palette { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .gallery-hero { padding-top: 12px; }
}
@media (max-width: 540px) {
  .gallery-columns { grid-template-columns: minmax(0, 1fr); }
  .gallery-header-label { display: none; }
  .ui-panel { padding: 14px; }
}
.dialog-examples { margin-top: 12px; }
.gift-confirm-example { font-size: 13px; }
.gift-confirm-example > p { margin: 0; }
.gift-example-total { display: flex; justify-content: space-between; gap: 8px; }
.gift-example-actions .ui-button-primary { flex: 1; }
.gallery-section #screenshots { scroll-margin-top: 16px; }
.scroll-demo { max-height: 285px; overflow: auto; }
.scroll-items { margin: 0; padding: 0; list-style: none; }
.scroll-items li { min-height: 48px; padding: 10px 6px; border-bottom: 1px solid var(--border); }
</style>



