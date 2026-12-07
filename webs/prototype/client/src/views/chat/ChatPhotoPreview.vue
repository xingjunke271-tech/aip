<script setup lang="ts">
import ClientDialog from "@client/components/ClientDialog.vue";
import UiIcon from "@client/components/UiIcon.vue";
import { chatPhotoFilename } from "../../prototype/chatPhoto";
import type { DemoPhoto } from "../../prototype/state";

defineProps<{
  photo: Pick<DemoPhoto, "id" | "characterId" | "name" | "image"> | null;
  showAlbumLink?: boolean;
}>();
const open = defineModel<boolean>({ required: true });
</script>

<template>
  <ClientDialog v-model="open" class="photo-dialog" :title="photo ? `${photo.name}的留影` : '照片预览'">
    <img v-if="photo" class="photo-image" :src="photo.image" :alt="`${photo.name}的留影`" />
    <template v-if="photo" #footer>
      <a class="button secondary" :href="photo.image" :download="chatPhotoFilename(photo)">
        <UiIcon name="download" :size="18" />下载照片
      </a>
      <RouterLink v-if="showAlbumLink" class="button secondary"
        :to="{ path: '/account', query: { tab: 'album', character: photo.characterId } }" @click="open = false">
        心动相册
      </RouterLink>
    </template>
  </ClientDialog>
</template>

<style scoped>
.photo-dialog {
  --ui-dialog-width: 560px;
  --ui-panel-raised: var(--surface);
}
.photo-dialog :deep(.ui-dialog-close) {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--bg);
  color: var(--text);
}
.photo-dialog :deep(.ui-dialog-footer) { flex-wrap: wrap; }
.photo-image {
  display: block;
  width: 100%;
  max-height: min(60vh, 660px);
  object-fit: contain;
}
</style>
