<script setup lang="ts">
import { clientText as ct } from '../locales/client';

import { onUnmounted, ref, watch } from 'vue';
import UiIcon from './UiIcon.vue';

const props = defineProps<{ id: string; maxFiles: number; maxSizeMb: number; disabled?: boolean; label?: string }>();
const files = defineModel<File[]>({ required: true });
const error = ref('');
const previews = ref<{ file: File; url: string }[]>([]);
const urls = new Map<File, string>();
const acceptedTypes = ['image/jpeg', 'image/png', 'image/webp'];

// 更新预览，并释放已从选择中移除的图片地址。
watch(files, selected => {
  for (const [file, url] of urls) {
    if (!selected.includes(file)) {
      URL.revokeObjectURL(url);
      urls.delete(file);
    }
  }
  previews.value = selected.map(file => {
    const url = urls.get(file) ?? URL.createObjectURL(file);
    urls.set(file, url);
    return { file, url };
  });
}, { immediate: true, deep: true });

// 选择和粘贴共用相同的图片校验。
function addImages(incoming: readonly File[]) {
  if (props.disabled) return;
  const selected = [...files.value];
  error.value = '';
  for (const file of incoming) {
    if (selected.length >= props.maxFiles) {
      error.value = ct('最多添加 {0} 张图片',props.maxFiles);
      break;
    }
    if ((file.type && !acceptedTypes.includes(file.type)) || file.size === 0 || file.size > props.maxSizeMb * 1024 * 1024) {
      error.value = ct('请选择不超过 {0} MB 的 JPG、PNG 或 WebP 图片',props.maxSizeMb);
      continue;
    }
    selected.push(file);
  }
  files.value = selected;
}

// 从文件选择器读取图片。
function selectImages(event: Event) {
  const input = event.target as HTMLInputElement;
  addImages(Array.from(input.files ?? []));
  input.value = '';
}

// 只在上传区域接收剪贴板图片，保留页面中的普通文本粘贴。
function pasteImages(event: ClipboardEvent) {
  if (props.disabled || !event.clipboardData) return;
  const { files, items } = event.clipboardData;
  const pasted = Array.from(files).filter(file => file.type.startsWith('image/'));
  if (!pasted.length) {
    for (const item of Array.from(items)) {
      if (!item.type.startsWith('image/')) continue;
      const file = item.getAsFile();
      if (file) pasted.push(file);
    }
  }
  if (!pasted.length) return;
  event.preventDefault();
  addImages(pasted);
}

// 从表单移除指定的待上传图片。
function removeImage(index: number) {
  files.value = files.value.filter((_, position) => position !== index);
  error.value = '';
}

onUnmounted(() => {
  for (const url of urls.values()) URL.revokeObjectURL(url);
});
</script>

<template>
  <div class="client-image-picker">
    <div class="image-picker-trigger" :class="{ unavailable: disabled || files.length >= maxFiles }" tabindex="0" role="group" :aria-describedby="id + '-hint'" @paste="pasteImages">
      <input
        :id="id"
        type="file"
        :accept="acceptedTypes.join(',')"
        :multiple="maxFiles > 1"
        :disabled="disabled || files.length >= maxFiles"
        :aria-label="label"
        :aria-describedby="id + '-hint'"
        @change="selectImages"
      >
      <UiIcon name="plus" :size="18" />
      <span>{{ label ?? ct('添加图片') }}</span>
      <span v-if="maxFiles > 1" class="image-picker-count">{{ files.length }} / {{ maxFiles }}</span>
    </div>
    <small :id="id + '-hint'" class="image-picker-hint">{{ ct('支持 JPG、PNG、WebP，每张不超过') }} {{ maxSizeMb }} {{ ct('MB。聚焦上传区域后可用 Ctrl+V / ⌘V 粘贴。') }}</small>
    <small v-if="error" class="image-picker-error" role="alert">{{ error }}</small>
    <ul v-if="previews.length" class="image-picker-previews">
      <li v-for="(picture, index) in previews" :key="picture.url + '-' + index">
        <img :src="picture.url" :alt="picture.file.name">
        <button type="button" :disabled="disabled" :aria-label="ct('移除第 {0} 张图片',index+1)" @click="removeImage(index)">
          <UiIcon name="close" :size="16" />
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.client-image-picker { display: grid; gap: 8px; }
.image-picker-trigger {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 10px 12px;
  border: 1px dashed #655078;
  border-radius: 9px;
  background: var(--ui-control-bg);
  color: var(--purple);
}
.image-picker-trigger input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.image-picker-trigger:focus-within { outline: 1px solid var(--ui-input-focus); outline-offset: 0; }
.image-picker-trigger.unavailable { opacity: .65; }
.image-picker-trigger input:disabled { cursor: default; }
.image-picker-count { margin-inline-start: auto; }
.image-picker-count, .image-picker-hint { color: var(--muted); }
.image-picker-error { color: var(--ui-danger); }
.image-picker-previews { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; list-style: none; }
.image-picker-previews li { position: relative; width: clamp(64px, 23vw, 108px); aspect-ratio: 1; overflow: hidden; border-radius: 8px; background: var(--ui-control-bg); }
.image-picker-previews img { display: block; width: 100%; height: 100%; object-fit: contain; }
.image-picker-previews button {
  position: absolute;
  inset-block-start: 4px;
  inset-inline-end: 4px;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: #18111f;
  color: white;
}
</style>

