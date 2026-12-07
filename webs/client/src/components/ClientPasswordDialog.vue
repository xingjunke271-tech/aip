<script setup lang="ts">
import { ref } from 'vue';
import { changeClientPassword } from '../api/client-api';
import { showClientToast } from '../state/client-toast';
import { authText as t } from '../locales/auth';
import { isValidClientPassword } from '../utils/passwordPolicy';
import ClientButton from './ClientButton.vue';
import ClientDialog from './ClientDialog.vue';
import PasswordInput from './PasswordInput.vue';

const open = defineModel<boolean>({ required: true });
const currentPassword = ref('');
const newPassword = ref('');
const confirmation = ref('');
const busy = ref(false);

// 验证两次新密码并提交修改。
async function submit() {
  if (busy.value) return;
  if (!currentPassword.value) return showClientToast(t('passwordMissing'), 'error');
  if (!isValidClientPassword(newPassword.value)) return showClientToast(t('rule'), 'error');
  if (newPassword.value === currentPassword.value) return showClientToast(t('passwordUnchanged'), 'error');
  if (confirmation.value !== newPassword.value) return showClientToast(t('passwordMismatch'), 'error');
  busy.value = true;
  try {
    await changeClientPassword(currentPassword.value, newPassword.value);
    open.value = false;
    showClientToast(t('passwordChanged'), 'success');
  } catch (failure) {
    showClientToast(failure instanceof Error ? failure.message : t('failed'), 'error');
  } finally { busy.value = false; }
}

// 退场后清除密码表单。
function afterClose() {
  currentPassword.value = newPassword.value = confirmation.value = '';
}
</script>

<template>
  <ClientDialog v-model="open" :title="t('changePassword')" :close-label="t('close')" :busy="busy" @closed="afterClose">
    <form class="ui-stack" novalidate @submit.prevent="submit">
      <div class="ui-field">
        <label for="account-current-password">{{ t('currentPassword') }}</label>
        <PasswordInput id="account-current-password" v-model="currentPassword" autocomplete="current-password" required maxlength="128"
          :disabled="busy" :show-label="t('showPassword')" :hide-label="t('hidePassword')" />
      </div>
      <div class="ui-field">
        <label for="account-new-password">{{ t('newPassword') }}</label>
        <PasswordInput id="account-new-password" v-model="newPassword" autocomplete="new-password" required minlength="8" maxlength="128"
          aria-describedby="account-password-rule" :disabled="busy" :show-label="t('showPassword')" :hide-label="t('hidePassword')" />
        <small id="account-password-rule" class="client-muted">{{ t('rule') }}</small>
      </div>
      <div class="ui-field">
        <label for="account-confirm-password">{{ t('confirmPassword') }}</label>
        <PasswordInput id="account-confirm-password" v-model="confirmation" autocomplete="new-password" required maxlength="128"
          :disabled="busy" :show-label="t('showPassword')" :hide-label="t('hidePassword')" />
      </div>
      <ClientButton block variant="primary" type="submit" :loading="busy">{{ t('savePassword') }}</ClientButton>
    </form>
  </ClientDialog>
</template>

