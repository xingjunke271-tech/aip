<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { ClientChatMemory } from '@aip/contracts';
import { deleteClientChatMemory, listClientChatMemories } from '../../api/client-api';
import { clientLanguage } from '../../locales/client-language';
import ClientButton from '../../components/ClientButton.vue';
import ClientDialog from '../../components/ClientDialog.vue';
import { showClientToast } from '../../state/client-toast';
import UiIcon from '../../components/UiIcon.vue';

const props = defineProps<{ characterId: string; privateMode: boolean }>();
const open = defineModel<boolean>({ required: true });
const memories = ref<ClientChatMemory[]>([]);
const loading = ref(false);
const busy = ref(false);
const loadError = ref('');
const deleting = ref<ClientChatMemory>();
let readVersion = 0;

const translations = {
  'zh-CN': ['被认真记住的小事','还没有共同记忆','加载中…','重试','删除','取消','删除这条记忆？','暂时无法完成，请稍后再试','关闭'],
  'zh-TW': ['被認真記住的小事','還沒有共同記憶','載入中…','重試','刪除','取消','刪除這則記憶？','暫時無法完成，請稍後再試','關閉'],
  en: ['Little things we remember','No shared memories yet','Loading…','Retry','Delete','Cancel','Delete this memory?','Try again in a moment.','Close'],
  ja: ['大切な思い出','まだ思い出はありません','読み込み中…','再試行','削除','キャンセル','この思い出を削除しますか？','しばらくしてからもう一度お試しください。','閉じる'],
  ko: ['소중히 기억하는 이야기','아직 함께한 기억이 없어요','불러오는 중…','다시 시도','삭제','취소','이 기억을 삭제할까요?','잠시 후 다시 시도해 주세요.','닫기'],
} as const;
const labels = computed(()=>{
  const [title,empty,loading,retry,remove,cancel,confirm,error,close] = translations[clientLanguage.value];
  return { title,empty,loading,retry,remove,cancel,confirm,error,close };
});

// 每次打开时读取该角色的最新记忆，忽略旧会话的迟到响应。
async function loadMemories() {
  const version = ++readVersion;
  loading.value = true;
  loadError.value = '';
  try {
    const { data } = await listClientChatMemories(props.characterId,props.privateMode);
    if (version === readVersion) memories.value = data;
  } catch (error) {
    if (version === readVersion) loadError.value = error instanceof Error ? error.message : labels.value.error;
  } finally {
    if (version === readVersion) loading.value = false;
  }
}

// 确认删除后从当前会话列表移除这条记忆。
async function confirmDelete() {
  const memory = deleting.value;
  if (!memory || memory.shared || busy.value) return;
  const characterId = props.characterId;
  const version = readVersion;
  busy.value = true;
  try {
    await deleteClientChatMemory(characterId,memory.id,memory.version);
    if (version === readVersion) {
      memories.value = memories.value.filter(item=>item.id!==memory.id);
      deleting.value = undefined;
    }
  } catch (error) {
    if (version === readVersion) {
      showClientToast(error instanceof Error ? error.message : labels.value.error,'error');
      if ((error as { code?: string })?.code==='chatMemoryChanged') {
        void loadMemories();
        deleting.value = undefined;
      }
    }
  } finally { busy.value = false; }
}

watch([open,()=>props.characterId],([visible])=>{
  if (!visible) { readVersion++; return; }
  memories.value = [];
  deleting.value = undefined;
  void loadMemories();
});
</script>

<template>
  <ClientDialog v-model="open" :title="labels.title" :close-label="labels.close" :busy="busy" class="chat-memory-dialog">
    <p v-if="loading" class="memory-state client-muted" role="status">{{ labels.loading }}</p>
    <div v-else-if="loadError" class="memory-state">
      <p class="client-error" role="alert">{{ loadError }}</p>
      <ClientButton variant="text" @click="loadMemories">{{ labels.retry }}</ClientButton>
    </div>
    <div v-else-if="!memories.length" class="memory-state client-muted">
      <UiIcon name="book" :size="24" />
      <p>{{ labels.empty }}</p>
    </div>
    <ul v-else class="memory-list">
      <li v-for="memory in memories" :key="memory.id" class="chat-memory-card">
        <div class="memory-row">
          <div class="memory-copy">
            <p class="memory-text">{{ memory.text }}</p>
            <time v-if="memory.date" class="client-muted">{{ memory.date }}{{ memory.time ? ' ' + memory.time : '' }}</time>
          </div>
          <button v-if="!memory.shared" type="button" class="ui-button ui-button-icon memory-delete" :aria-label="labels.remove" :title="labels.remove"
            :aria-expanded="deleting?.id === memory.id" :disabled="busy" @click="deleting = deleting?.id === memory.id ? undefined : memory">
            <UiIcon name="trash" :size="17" />
          </button>
        </div>
        <div v-if="deleting?.id === memory.id" class="memory-confirm">
          <p>{{ labels.confirm }}</p>
          <div class="memory-actions">
            <ClientButton size="small" :disabled="busy" @click="deleting=undefined">{{ labels.cancel }}</ClientButton>
            <ClientButton size="small" variant="danger" :loading="busy" @click="confirmDelete">{{ labels.remove }}</ClientButton>
          </div>
        </div>
      </li>
    </ul>
  </ClientDialog>
</template>

<style scoped>
.chat-memory-dialog { --ui-dialog-width: 500px; }
.memory-state { min-height: 104px; display: grid; place-content: center; justify-items: center; text-align: center; }
.memory-list { margin: 0 0 8px; padding: 0; list-style: none; display: grid; gap: 10px; }
.chat-memory-card { padding: 8px 8px 8px 12px; border: 1px solid var(--ui-control-border); border-radius: 10px; }
.memory-row { display: flex; align-items: center; gap: 8px; }
.memory-copy { flex: 1; min-width: 0; padding-block: 4px; }
.memory-text { margin: 0; font-size: .875rem; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.memory-copy time { display: block; margin-top: 4px; font-size: .75rem; }
.memory-delete { flex: none; min-height: 44px; }
.memory-confirm { margin: 4px 4px 4px 0; font-size: .875rem; }
.memory-confirm p { margin: 0; }
.memory-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
</style>
