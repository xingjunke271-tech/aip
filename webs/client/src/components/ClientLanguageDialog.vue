<script setup lang="ts">
import { clientLanguage, clientLanguages, navigationLabel } from '../locales/client-language';
import { ref } from 'vue';
import type { ClientLocale } from '@aip/contracts';
import { saveClientLanguage } from '../api/client-api';
import { showClientToast } from '../state/client-toast';
import { authText } from '../locales/auth';
import ClientDialog from './ClientDialog.vue';

const busy=ref(false);
// 保存成功后关闭语言选择，失败保留当前选择供用户重试。
async function selectLanguage(language:ClientLocale){if(busy.value)return;busy.value=true;try{await saveClientLanguage(language);open.value=false;}catch(error){showClientToast(error instanceof Error?error.message:authText('failed'),'error');}finally{busy.value=false;}}
const open = defineModel<boolean>({ required: true });
</script>

<template>
  <ClientDialog v-model="open" :busy="busy" :close-label="authText('close')" :title="navigationLabel('language')">
    <div class="ui-stack">
      <button v-for="language in clientLanguages" :key="language.value" type="button" class="ui-button"
        :disabled="busy" :aria-pressed="clientLanguage === language.value" :lang="language.value"
        @click="selectLanguage(language.value)">{{ language.label }}</button>
    </div>
  </ClientDialog>
</template>

<style scoped>
.ui-button[aria-pressed=true] { color: var(--purple); border-color: var(--purple); }
</style>
