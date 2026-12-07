<script setup lang="ts">
import { clientText as ct } from '../locales/client';

import { onUnmounted, ref, useId, watch } from 'vue';
import ClientDialog from './ClientDialog.vue';

const open = ref(false);
const kind = ref<'alert' | 'confirm' | 'prompt'>('alert');
const message = ref('');
const title = ref('');
const value = ref('');
const fieldId = useId();
let settle: ((result: string | boolean | null) => void) | undefined;

// 关闭弹窗并结算等待结果。
function finish(result: string | boolean | null) {
  const resolve = settle;
  settle = undefined;
  open.value = false;
  resolve?.(result);
}

// 打开消息弹窗，同一宿主一次只显示一条。
function ask(mode: typeof kind.value, text: string, heading: string, initial = '') {
  if (settle) return Promise.resolve(mode === 'prompt' ? null : false);
  kind.value = mode;
  title.value = heading;
  message.value = text;
  value.value = initial;
  open.value = true;
  return new Promise<string | boolean | null>(resolve => { settle = resolve; });
}

// 显示提示，关闭后继续。
async function alert(text: string, heading = ct('提示')) { await ask('alert', text, heading); }

// 等待确认，取消或关闭时返回 false。
async function confirm(text: string, heading = ct('请确认')) { return await ask('confirm', text, heading) === true; }

// 等待输入，取消或关闭时返回 null。
async function prompt(text: string, initial = '', heading = ct('请输入')) {
  const result = await ask('prompt', text, heading, initial);
  return typeof result === 'string' ? result : null;
}

watch(open, visible => { if (!visible && settle) finish(kind.value === 'prompt' ? null : false); }, { flush: 'sync' });
onUnmounted(() => settle?.(null));
defineExpose({ alert, confirm, prompt });
</script>

<template>
  <ClientDialog v-model="open" :title="title" persistent>
    <form :id="fieldId + '-form'" class="ui-field" @submit.prevent="finish(kind === 'prompt' ? value : true)">
      <label v-if="kind === 'prompt'" :for="fieldId">{{ message }}</label>
      <p v-else class="message-copy">{{ message }}</p>
      <input v-if="kind === 'prompt'" :id="fieldId" v-model="value" autofocus />
    </form>
    <template #footer>
      <button v-if="kind !== 'alert'" type="button" class="ui-button" @click="finish(kind === 'prompt' ? null : false)">{{ ct('取消') }}</button>
      <button type="submit" :form="fieldId + '-form'" class="ui-button ui-button-primary">{{ ct('确定') }}</button>
    </template>
  </ClientDialog>
</template>

<style scoped>
.message-copy { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
