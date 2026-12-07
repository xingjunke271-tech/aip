<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { clientAccount, completeClientProfile } from '../api/client-api';
import { showClientToast } from '../state/client-toast';
import { discoveryText as t } from '../locales/discovery';
import ClientChoiceGroup from './ClientChoiceGroup.vue';
import ClientDialog from './ClientDialog.vue';

const open = ref(false);
const nickname = ref(clientAccount.value?.nickname ?? '');
const gender = ref<string>(clientAccount.value?.gender ?? '');
const busy = ref(false);
const nicknameError = ref('');
const names = ['星野', '晚风', '月见', '小满', '初晴', '拾光'];

// 打开首页资料弹窗。
function show() { open.value = true; }

// 随机填入一个可编辑的昵称。
function randomNickname() {
  nickname.value = names[Math.floor(Math.random() * names.length)] + String(100 + Math.floor(Math.random() * 900));
  nicknameError.value = '';
}

// 保存首次资料，失败时保留输入。
async function save() {
  const selectedGender = gender.value;
  if (busy.value || (selectedGender !== '男' && selectedGender !== '女')) return;
  if (!nickname.value.trim()) { nicknameError.value = t('enterNickname'); return; }
  busy.value = true;
  try {
    await completeClientProfile({ nickname: nickname.value.trim(), gender: selectedGender });
    open.value = false;
  } catch (failure) {
    showClientToast(failure instanceof Error ? failure.message : t('saveFailed'),'error');
  } finally { busy.value = false; }
}

onMounted(show);
</script>

<template>
  <button v-if="!open" type="button" class="profile-open" @click="show">{{ t('setup') }}</button>
  <ClientDialog v-model="open" :title="t('setup')" :close-label="t('close')" :busy="busy" persistent>

    <form @submit.prevent="save">
      <fieldset :disabled="busy">
        <label for="setup-nickname">{{ t('nickname') }}</label>
        <div class="client-input-row">
          <input id="setup-nickname" v-model="nickname" required maxlength="20" autocomplete="nickname" :placeholder="t('enterNickname')"
            :aria-invalid="!!nicknameError" :aria-describedby="nicknameError ? 'setup-nickname-error' : undefined" @input="nicknameError=''" />
          <button type="button" @click="randomNickname">{{ t('random') }}</button>
        </div>
        <p v-if="nicknameError" id="setup-nickname-error" class="client-error" role="alert">{{ nicknameError }}</p>
        <ClientChoiceGroup v-model="gender" :label="t('gender')" required
          :options="[{ value: '女', label: t('woman') }, { value: '男', label: t('man') }]" />
        <div class="profile-actions">
          <button type="button" @click="open = false">{{ t('later') }}</button>
          <button class="client-primary" type="submit">{{ t(busy ? 'saving' : 'save') }}</button>
        </div>
      </fieldset>
    </form>
  </ClientDialog>
</template>

<style scoped>
.profile-open { margin-bottom: 18px; }
form > fieldset { display: grid; gap: 12px; min-width: 0; margin: 0; padding: 0; border: 0; }
form p { margin: 0; }
.profile-actions { display: flex; gap: 12px; align-items: center; }
.profile-actions { justify-content: flex-end; margin-top: 10px; }
</style>

