<script setup lang="ts">
import { ref,watch } from 'vue';
import ClientDialog from './ClientDialog.vue';
import ClientButton from './ClientButton.vue';
import UiIcon from './UiIcon.vue';
import { clientPhotoUrl,downloadClientPhoto,restoreClientSession } from '../api/client-api';
import { clientText as ct } from '../locales/client';
import { showClientToast } from '../state/client-toast';

const props=defineProps<{id:string;characterId?:string;description:string}>();
const open=defineModel<boolean>({required:true});
const error=ref(false);
const imageLoaded=ref(false);
const revision=ref(0);
watch([open,()=>props.id],([visible])=>{
  if(visible){
    error.value=false;
    imageLoaded.value=false;
  }
});

// 先恢复账号会话，再重试读取受保护的照片。
async function retry(){
  await restoreClientSession(true).catch(()=>false);
  error.value=false;
  revision.value++;
}

// 下载失败时在当前照片预览中给出反馈。
async function download(){
  try{await downloadClientPhoto(props.id);}
  catch{showClientToast(ct('照片读取失败，请重试'),'error');}
}
</script>

<template>
  <ClientDialog v-model="open" :title="ct('照片预览')" hide-header class="photo-preview-dialog">
    <div v-if="error" class="ui-stack photo-preview-status">
      <p role="alert">{{ ct('照片读取失败，请重试') }}</p>
      <ClientButton variant="text" :action="retry">{{ ct('重试') }}</ClientButton>
    </div>
    <div v-else-if="open" class="photo-preview-stage">
      <p v-if="!imageLoaded" class="photo-preview-status" role="status">{{ ct('正在加载…') }}</p>
      <img v-show="imageLoaded" :key="id + ':' + revision" :src="clientPhotoUrl(id)" :alt="description" @load="imageLoaded=true" @error="error=true; imageLoaded=false" />
      <div v-if="imageLoaded" class="photo-preview-actions">
        <ClientButton :action="download"><UiIcon name="download" :size="16" />{{ ct('下载照片') }}</ClientButton>
        <RouterLink v-if="characterId" class="ui-button" :to="{name:'account',query:{tab:'album',characterId}}" @click="open=false">{{ ct('心动相册') }}</RouterLink>
      </div>
    </div>
  </ClientDialog>
</template>

<style scoped>
.photo-preview-dialog {
  --ui-dialog-width: 1200px;
  --ui-dialog-content-padding: 0;
  --ui-panel-raised: var(--surface);
  --photo-preview-inset: 16px;
}
.photo-preview-dialog :deep(.ui-dialog-panel.ui-dialog-close-only) {
  width: fit-content;
  max-width: min(var(--ui-dialog-width), 100%);
  max-height: 100%;
  padding: 0;
  border-radius: 0;
}
.photo-preview-dialog :deep(.ui-button.ui-dialog-close) {
  inset-block-start: 8px;
  inset-inline-end: 8px;
}
.photo-preview-stage { position: relative; }
.photo-preview-stage img {
  display: block;
  max-width: 100%;
  max-height: calc(100vh - 2 * var(--photo-preview-inset));
  max-height: calc(100dvh - 2 * var(--photo-preview-inset) - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
  object-fit: contain;
  border-radius: 0;
}
.photo-preview-actions {
  position: absolute;
  inset: auto 8px 8px;
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
  pointer-events: none;
}
.photo-preview-actions .ui-button { padding-inline: 10px; font-size: 13px; pointer-events: auto; }
.photo-preview-dialog :deep(.ui-button.ui-dialog-close),
.photo-preview-dialog :deep(.ui-button.ui-button-icon.ui-dialog-close:hover:not(:disabled)),
.photo-preview-actions .ui-button {
  background: rgb(0 0 0 / 50%);
  color: #fff;
}
.photo-preview-status {
  width: min(320px, calc(100vw - 2 * var(--photo-preview-inset)));
  max-width: 100%;
  min-height: 144px;
  margin: 0;
  padding: 56px 16px 16px;
}
@media (max-width: 767px) {
  .photo-preview-dialog {
    --photo-preview-inset: 8px;
    padding: calc(var(--photo-preview-inset) + env(safe-area-inset-top, 0px))
      calc(var(--photo-preview-inset) + env(safe-area-inset-right, 0px))
      calc(var(--photo-preview-inset) + env(safe-area-inset-bottom, 0px))
      calc(var(--photo-preview-inset) + env(safe-area-inset-left, 0px));
  }
}
</style>
