<script setup lang="ts">
import { clientErrorCode } from '../../api/client-api';
import { clientLanguage } from '../../locales/client-language';
import { clientText as ct } from '../../locales/client';

import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ClientFeedbackDetail, ClientFeedbackSummary, ClientFeedbackUpdate, FeedbackDiagnostics } from '@aip/contracts';
import { createFeedback, getFeedback, listFeedback, sendFeedbackReply } from '../../api/client-api';
import { onFeedbackUpdate } from '../../api/client-chat-socket';
import { showClientToast } from '../../state/client-toast';
import { authText } from '../../locales/auth';
import ClientButton from '../../components/ClientButton.vue';
import ClientImagePicker from '../../components/ClientImagePicker.vue';
import ClientSelect from '../../components/ClientSelect.vue';

const route = useRoute();
const router = useRouter();
const creating = route.name === 'feedback-new';
const id = route.name === 'feedback-detail' ? String(route.params.id) : '';
const categories = computed(()=>[
  { value: 'bug', label: ct('功能异常') },
  { value: 'account', label: ct('账号问题') },
  { value: 'billing', label: ct('消费问题') },
  { value: 'suggestion', label: ct('建议') },
  { value: 'other', label: ct('其他') },
]);
const statuses = { pending: '待处理', processing: '处理中', resolved: '已解决', closed: '已关闭' };
const form = reactive({ category: 'bug', content: '', contact: '' });
const pictures = ref<File[]>([]);
const error = ref('');
const contentError = ref('');
const saving = ref(false);
const loading = ref(false);
const history = ref<ClientFeedbackSummary[]>([]);
const detail = ref<ClientFeedbackDetail | null>(null);
const currentPage = ref(1);
const nextPage = ref<number | null>(null);
const message = ref('');
const heading = computed(() => detail.value?.title ?? authText('feedbackLink'));
const canReply = computed(() => detail.value?.status === 'pending' || detail.value?.status === 'processing');
const dateFormatter = computed(()=>new Intl.DateTimeFormat(clientLanguage.value, { dateStyle: 'medium', timeStyle: 'short' }));
const pendingUpdates:ClientFeedbackUpdate[]=[];

// 更新反馈列表或详情的状态，并对公开回复按编号去重。
function applyUpdate(event:ClientFeedbackUpdate) {
  const item=detail.value?.id===event.feedbackId ? detail.value : history.value.find(entry=>entry.id===event.feedbackId);
  if (item && Date.parse(event.updatedAt)>=Date.parse(item.updatedAt)) {
    item.status=event.status;
    item.updatedAt=event.updatedAt;
  }
  if (event.type!=='feedback-reply' || detail.value?.id!==event.feedbackId) return;
  const entry=event.message;
  if (detail.value.entries.some(item=>item.id===entry.id)) return;
  detail.value.entries.push(entry);
  detail.value.entries.sort((left,right)=>Date.parse(left.createdAt)-Date.parse(right.createdAt)||left.id.localeCompare(right.id));
}

const stopFeedback=onFeedbackUpdate(event=>{
  if (loading.value) pendingUpdates.push(event);
  applyUpdate(event);
});

// 自动采集用于复现界面问题的浏览器与设备信息。
function collectDiagnostics(): FeedbackDiagnostics {
  const ua = navigator.userAgent;
  const tablet = /iPad|Tablet|Android(?!.*Mobile)/i.test(ua)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const dimensions = (width: number, height: number) => ({ width: Math.min(width, 16384), height: Math.min(height, 16384) });
  return {
    platform: navigator.platform.slice(0, 80),
    device: tablet ? 'tablet' : /Mobile|iPhone|iPod/i.test(ua) ? 'mobile' : 'desktop',
    screen: dimensions(window.screen.width, window.screen.height),
    viewport: dimensions(window.innerWidth, window.innerHeight),
    pixelRatio: Math.min(window.devicePixelRatio || 1, 20),
    language: navigator.language.slice(0, 35),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone?.slice(0, 80),
  };
}

// 提交反馈，并打开新建的反馈会话。
async function submit() {
  if (saving.value) return;
  if (!form.content.trim()) {
    contentError.value = ct('请填写问题描述');
    return;
  }
  saving.value = true;
  try {
    const body = new FormData();
    body.append('details', JSON.stringify({ ...form, diagnostics: collectDiagnostics() }));
    for (const file of pictures.value) body.append('image', file);
    const { data } = await createFeedback(body);
    await router.replace({ name: 'feedback-detail', params: { id: data.id } });
    showClientToast(ct('反馈已提交'),'success');
  } catch (failure) {
    showClientToast(failure instanceof Error ? failure.message : ct('反馈提交失败'),'error');
  } finally {
    saving.value = false;
  }
}

// 加载反馈列表的指定页。
async function loadHistory(page: number) {
  if (loading.value) return;
  loading.value = true;
  error.value = '';
  try {
    const result = await listFeedback(page);
    history.value = result.data;
    currentPage.value = page;
    nextPage.value = result.nextPage;
  } catch (failure) {
    const reason = failure instanceof Error ? failure.message : ct('反馈加载失败');
    if (history.value.length) showClientToast(reason,'error');
    else error.value = reason;
  } finally {
    loading.value = false;
    for (const event of pendingUpdates.splice(0)) applyUpdate(event);
  }
}

// 刷新当前会话，或向上加载更早的留言。
async function loadDetail(before?: string) {
  if (loading.value) return;
  loading.value = true;
  error.value = '';
  try {
    const { data } = await getFeedback(id, before);
    detail.value = before && detail.value ? { ...data, entries: [...data.entries, ...detail.value.entries] } : data;
  } catch (failure) {
    const reason = failure instanceof Error ? failure.message : ct('反馈加载失败');
    if (detail.value) showClientToast(reason,'error');
    else error.value = reason;
  } finally {
    loading.value = false;
    for (const event of pendingUpdates.splice(0)) applyUpdate(event);
  }
}

// 发送补充说明，保留已加载的历史留言。
async function reply() {
  if (saving.value || loading.value || !detail.value || !canReply.value || !message.value.trim()) return;
  saving.value = true;
  try {
    const { data, status, updatedAt } = await sendFeedbackReply(id, message.value.trim());
    detail.value.entries.push(data);
    const at = updatedAt ?? data.createdAt;
    applyUpdate({ type: 'feedback-status', feedbackId: id, status, updatedAt: at });
    message.value = '';
  } catch (failure) {
    showClientToast(failure instanceof Error ? failure.message : ct('留言发送失败'),'error');
    if (clientErrorCode(failure)==='feedbackFinished') await loadDetail();
  } finally {
    saving.value = false;
  }
}

// 构建只能由当前反馈持有人访问的截图地址。
function attachmentUrl(attachmentId: string) {
  return '/api/v1/feedback/' + encodeURIComponent(id) + '/attachments/' + encodeURIComponent(attachmentId);
}

onMounted(() => {
  if (id) void loadDetail();
  else if (!creating) void loadHistory(1);
});
onUnmounted(stopFeedback);
</script>

<template>
  <section class="feedback-page">
    <RouterLink v-if="id || creating" class="feedback-link" :to="{ name: 'feedback' }">
      <span aria-hidden="true">←</span> {{ authText('feedbackLink') }}
    </RouterLink>
    <header v-if="!creating" class="feedback-header">
      <h1>{{ heading }}</h1>
      <RouterLink v-if="!id" class="ui-button ui-button-primary feedback-action" :to="{ name: 'feedback-new' }">{{ authText('newFeedback') }}</RouterLink>
      <button v-else class="feedback-secondary" type="button" :disabled="loading || saving" @click="loadDetail()">{{ ct('刷新') }}</button>
    </header>
    <p v-if="error" class="client-error" role="alert">{{ error }}</p>
    <form v-if="creating" class="feedback-surface feedback-form" @submit.prevent="submit">
      <fieldset :disabled="saving">
        <label for="feedback-category">{{ ct('反馈类型') }}</label>
        <ClientSelect id="feedback-category" v-model="form.category" :options="categories" :label="ct('反馈类型')" />
        <label for="feedback-content">{{ ct('问题描述') }}</label>
        <textarea id="feedback-content" v-model="form.content" rows="5" maxlength="4000" required :placeholder="ct('发生了什么？如果方便，请写出复现步骤。')"
          :aria-invalid="!!contentError" :aria-describedby="contentError ? 'feedback-content-error' : undefined" @input="contentError=''"></textarea>
        <small v-if="contentError" id="feedback-content-error" class="client-error" role="alert">{{ contentError }}</small>
        <label for="feedback-contact">{{ ct('联系方式') }} <span class="client-muted">{{ ct('（选填）') }}</span></label>
        <input id="feedback-contact" v-model="form.contact" maxlength="160" :placeholder="ct('邮箱、手机号或其他联系方式')">
        <label for="feedback-files">{{ ct('截图') }} <span class="client-muted">{{ ct('（选填）') }}</span></label>
        <ClientImagePicker id="feedback-files" v-model="pictures" :max-files="3" :max-size-mb="2" :disabled="saving" />
        <small class="client-muted">{{ ct('提交时会附上浏览器、设备信息和 IP 地址，用于排查问题。') }}</small>
        <ClientButton class="feedback-action" variant="primary" type="submit" :loading="saving">{{ ct('提交反馈') }}<template #loading>{{ ct('正在提交…') }}</template></ClientButton>
      </fieldset>
    </form>
    <template v-else-if="id">
      <p v-if="loading && !detail" role="status" class="client-muted">{{ ct('正在加载…') }}</p>
      <template v-if="detail">
        <div class="feedback-surface feedback-thread">
          <div class="feedback-meta"><span class="feedback-status">{{ ct(statuses[detail.status]) }}</span><time :datetime="detail.createdAt">{{ dateFormatter.format(new Date(detail.createdAt)) }}</time></div>
          <p>{{ detail.content }}</p>
          <small v-if="detail.contact" class="client-muted">{{ ct('联系方式') }} {{ detail.contact }}</small>
          <ul v-if="detail.attachments.length" class="feedback-pictures">
            <li v-for="(image, index) in detail.attachments" :key="image.id">
              <a :href="attachmentUrl(image.id)" target="_blank" rel="noopener"><img :src="attachmentUrl(image.id)" :alt="ct('查看截图 ') + (index + 1)" loading="lazy"></a>
            </li>
          </ul>
          <div class="feedback-messages">
            <button v-if="detail.nextMessageCursor" class="feedback-secondary" type="button" :disabled="loading || saving" @click="loadDetail(detail.nextMessageCursor)">{{ ct('查看更早留言') }}</button>
            <p v-if="!detail.entries.length" class="client-muted">{{ ct('暂无回复') }}</p>
            <article v-for="entry in detail.entries" :key="entry.id" :class="{ 'own-message': entry.kind === 'user' }">
              <div class="feedback-meta"><strong>{{ entry.kind === 'user' ? ct('我') : ct('客服') }}</strong><time :datetime="entry.createdAt">{{ dateFormatter.format(new Date(entry.createdAt)) }}</time></div>
              <p>{{ entry.content }}</p>
            </article>
          </div>
          <form v-if="canReply" @submit.prevent="reply">
            <fieldset :disabled="saving">
              <label for="feedback-message">{{ ct('补充留言') }}</label>
              <textarea id="feedback-message" v-model="message" maxlength="4000" rows="3" :placeholder="ct('写下你的留言')"></textarea>
              <ClientButton class="feedback-action" variant="primary" type="submit" :loading="saving" :disabled="loading || !message.trim()">{{ ct('发送留言') }}<template #loading>{{ ct('正在发送…') }}</template></ClientButton>
            </fieldset>
          </form>
          <p v-else class="client-muted">{{ ct('该反馈已结束') }}</p>
        </div>
      </template>
    </template>
    <template v-else>
      <p v-if="loading && !history.length" role="status" class="client-muted">{{ ct('正在加载…') }}</p>
      <p v-else-if="!history.length && !error" class="feedback-surface client-muted">{{ ct('你还没有提交过反馈。') }}</p>
      <button v-if="error && !history.length" class="feedback-secondary" type="button" @click="loadHistory(currentPage)">{{ ct('重试') }}</button>
      <ul v-if="history.length" class="feedback-surface feedback-list">
        <li v-for="item in history" :key="item.id">
          <RouterLink :to="{ name: 'feedback-detail', params: { id: item.id } }">
            <strong>{{ item.title }}</strong>
            <span class="feedback-status">{{ ct(statuses[item.status]) }}</span>
            <small class="client-muted">{{ ct('更新于') }} {{ dateFormatter.format(new Date(item.updatedAt)) }}</small>
          </RouterLink>
        </li>
      </ul>
      <nav v-if="currentPage > 1 || nextPage" class="feedback-pages" :aria-label="ct('反馈分页')">
        <button class="feedback-secondary" type="button" :disabled="loading || currentPage === 1" @click="loadHistory(currentPage - 1)">{{ ct('上一页') }}</button>
        <span class="client-muted">{{ ct('第') }} {{ currentPage }} {{ ct('页') }}</span>
        <button class="feedback-secondary" type="button" :disabled="loading || !nextPage" @click="loadHistory(currentPage + 1)">{{ ct('下一页') }}</button>
      </nav>
    </template>
  </section>
</template>

<style scoped>
.feedback-page { max-width: 740px; margin: 0 auto; overflow-wrap: anywhere; }
.feedback-link { color: var(--purple); }
.feedback-header, .feedback-meta, .feedback-pages { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.feedback-header { margin: 12px 0 18px; }
.feedback-header h1 { margin: 0; font-size: clamp(22px, 5vw, 30px); }
.feedback-surface { margin: 0; padding: clamp(16px, 4vw, 28px); border: 1px solid #45364e; border-radius: 16px; background: #201927; }
.feedback-form { margin-top: 12px; }
fieldset { display: grid; gap: 9px; min-width: 0; padding: 0; margin: 0; border: 0; }
fieldset > label:not(:first-child) { margin-top: 8px; }
fieldset :is(input, textarea) { width: 100%; padding: 10px 12px; border: 1px solid #564560; border-radius: 8px; background: var(--ui-control-bg); color: inherit; font: inherit; }
textarea { resize: vertical; }
.feedback-secondary { display: inline-flex; justify-content: center; align-items: center; width: max-content; min-height: 40px; padding: 7px 14px; border-radius: 8px; border: 1px solid transparent; font: inherit; cursor: pointer; white-space: nowrap; }
.feedback-action { width: max-content; }
.feedback-secondary { color: var(--purple); border-color: #564560; background: transparent; }
button:disabled { opacity: .55; cursor: default; }
fieldset > .feedback-action { margin-top: 8px; }
.feedback-pictures { display: flex; flex-wrap: wrap; gap: 8px; padding: 0; margin: 4px 0; list-style: none; }
.feedback-pictures li { position: relative; width: clamp(64px, 23vw, 108px); aspect-ratio: 1; overflow: hidden; border-radius: 8px; background: var(--ui-control-bg); }
.feedback-pictures img { display: block; width: 100%; height: 100%; object-fit: contain; }
.feedback-list { padding-block: 4px; list-style: none; }
.feedback-list li + li { border-top: 1px solid #45364e; }
.feedback-list a { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 5px 12px; align-items: start; padding: 12px 0; color: inherit; }
.feedback-status { white-space: nowrap; border-radius: 16px; padding: 3px 9px; background: #3a294a; color: #dfc6ef; font-size: 12px; }
.feedback-meta { font-size: 12px; color: var(--muted); }
.feedback-thread p { white-space: pre-wrap; line-height: 1.65; }
.feedback-messages { display: grid; gap: 10px; border-block: 1px solid #45364e; margin: 16px 0; padding: 12px 0; }
.feedback-messages article { border-radius: 10px; padding: 10px 12px; background: #2f243b; }
.feedback-messages .own-message { background: #251d2d; }
.feedback-messages article p { margin: 7px 0 0; }
.feedback-pages { justify-content: flex-end; margin-top: 14px; }
</style>


