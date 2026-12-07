<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue';
import type { ClientChatSettings } from '@aip/contracts';
import affinityStages from '@aip/contracts/affinity-stages.json';
import ClientDialog from '../../components/ClientDialog.vue';
import ClientSwitch from '../../components/ClientSwitch.vue';
import { clientText as ct } from '../../locales/client';
import { readClientChatSettings,saveClientChatSettings,saveClientPrivateMode } from '../../api/client-api';
import { showClientToast } from '../../state/client-toast';
import ClientButton from '../../components/ClientButton.vue';
import UiIcon from '../../components/UiIcon.vue';

const props = defineProps<{ characterId: string; highest?: number; privateMode?: boolean }>();
const emit = defineEmits<{ privateModeSaved: [enabled:boolean] }>();
const open = defineModel<boolean>({ required: true });
const conversationTitle = useId();
const accountTitle = useId();
const settings=ref<ClientChatSettings>();
const loading=ref(false);
const saving=ref(false);
const loadFailed=ref(false);
const accountSettingsDisabled=computed(()=>loading.value||saving.value||loadFailed.value||!settings.value);
const privateThreshold = affinityStages[4]!.min;
const privateAllowed = computed(() => (props.highest ?? 0) >= privateThreshold);
const pendingPrivateMode = ref<boolean>();

// 保存当前对话的私密模式，失败时还原开关。
async function changePrivateMode(enabled:boolean) {
  if (!privateAllowed.value || props.privateMode === undefined || pendingPrivateMode.value !== undefined) return;
  pendingPrivateMode.value=enabled;
  try {
    const {data}=await saveClientPrivateMode(props.characterId,enabled);
    emit('privateModeSaved',data.privateMode);
  } catch(error) {
    showClientToast(error instanceof Error?error.message:ct('操作失败，请稍后再试。'),'error');
  } finally { pendingPrivateMode.value=undefined; }
}
// 读取服务端保存的账号偏好，加载失败可重试。
async function loadSettings(){
  if(loading.value||saving.value)return;
  loading.value=true;
  loadFailed.value=false;
  try { settings.value=(await readClientChatSettings()).data; }
  catch { loadFailed.value=true; }
  finally { loading.value=false; }
}
watch(open,visible=>{if(visible)void loadSettings();},{immediate:true});

// 保存成功后以服务端响应为准，保存失败保留原开关状态。
async function changeSetting(key:keyof ClientChatSettings,enabled:boolean){
  const previous=settings.value;
  if(accountSettingsDisabled.value||!previous)return;
  settings.value={...previous,[key]:enabled};
  saving.value=true;
  try { settings.value=(await saveClientChatSettings({[key]:enabled})).data; }
  catch(error){
    settings.value=previous;
    if(open.value)showClientToast(error instanceof Error?error.message:ct('操作失败，请稍后再试。'),'error');
  }
  finally {saving.value=false;}
}
</script>

<template>
  <ClientDialog v-model="open" class="chat-settings-dialog" :title="ct('聊天设置')">
    <div class="chat-settings-options">
      <section :aria-labelledby="conversationTitle">
        <h3 :id="conversationTitle">{{ ct('当前对话') }}</h3>
        <div class="chat-settings-card">
          <div class="chat-setting-item">
            <span class="chat-setting-icon"><UiIcon name="lock" :size="17" /></span>
            <ClientSwitch :model-value="pendingPrivateMode ?? privateMode ?? false" :label="ct('私密模式')"
              :disabled="!privateAllowed || privateMode === undefined || pendingPrivateMode !== undefined"
              :description="!privateAllowed ? ct('好感度达到 {0}% 解锁',privateThreshold) : undefined"
              @update:model-value="changePrivateMode" />
          </div>
        </div>
      </section>
      <section :aria-labelledby="accountTitle">
        <h3 :id="accountTitle">{{ ct('所有对话') }}</h3>
        <div class="chat-settings-card">
          <div class="chat-setting-item">
            <span class="chat-setting-icon"><UiIcon name="mic" :size="17" /></span>
            <div class="chat-setting-controls">
              <ClientSwitch :model-value="settings?.receiveVoice ?? false" :label="ct('接收语音消息')"
                :description="loading ? ct('正在加载…') : undefined"
                :disabled="accountSettingsDisabled" @update:model-value="changeSetting('receiveVoice',$event)" />
              <div v-if="loadFailed" class="chat-setting-error">
                <p class="client-error" role="alert">{{ ct('加载失败') }}</p>
                <ClientButton variant="text" size="small" @click="loadSettings">{{ ct('重试') }}</ClientButton>
              </div>
            </div>
          </div>
          <div class="chat-setting-item">
            <span class="chat-setting-icon"><UiIcon name="speaker" :size="17" /></span>
            <ClientSwitch :model-value="settings?.autoUnlockVoice ?? false" :label="ct('自动解锁语音')"
              :disabled="accountSettingsDisabled" @update:model-value="changeSetting('autoUnlockVoice',$event)" />
          </div>
          <div class="chat-setting-item">
            <span class="chat-setting-icon"><UiIcon name="image" :size="17" /></span>
            <ClientSwitch :model-value="settings?.autoUnlockImage ?? false" :label="ct('自动解锁图片')"
              :disabled="accountSettingsDisabled" @update:model-value="changeSetting('autoUnlockImage',$event)" />
          </div>
        </div>
      </section>
    </div>
  </ClientDialog>
</template>

<style scoped>
.chat-settings-dialog { --ui-dialog-width:440px; --ui-dialog-content-padding:0 18px 16px; }
.chat-settings-options { display:grid; gap:14px; }
.chat-settings-options h3 { margin:0 0 6px 2px; color:var(--muted); font-size:12px; font-weight:500; }
.chat-settings-card { padding-inline:11px; border:1px solid var(--ui-control-border); border-radius:12px; background:var(--ui-control-bg); }
.chat-setting-item { display:grid; grid-template-columns:30px minmax(0,1fr); align-items:start; gap:9px; padding-block:6px; }
.chat-setting-item + .chat-setting-item { border-block-start:1px solid var(--ui-control-border); }
.chat-setting-icon { display:grid; place-items:center; height:30px; margin-block-start:7px; border-radius:8px; color:var(--purple); background:var(--ui-panel-raised); }
.chat-setting-controls { min-width:0; }
.chat-setting-error { display:flex; align-items:center; flex-wrap:wrap; gap:4px 10px; }
.chat-setting-error p { margin:0; }
</style>
