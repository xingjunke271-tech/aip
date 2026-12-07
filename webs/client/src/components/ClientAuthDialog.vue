<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { authText as t } from '../locales/auth';
import { useRouter } from 'vue-router';
import { clientAuthDialog, showClientAuth } from '../state/client-auth-dialog';
import { authenticate, clientProfilePending } from '../api/client-api';
import { clientDestination } from '../router/client-router';
import ClientButton from './ClientButton.vue';
import ClientDialog from './ClientDialog.vue';
import { showClientToast } from '../state/client-toast';
import EmailInput from './EmailInput.vue';
import PasswordInput from './PasswordInput.vue';
import UiIcon from './UiIcon.vue';
import { isValidClientPassword } from '../utils/passwordPolicy';

const router = useRouter();
const registering = computed(() => clientAuthDialog.value?.mode === 'register');
const recovering = ref(false);
const title = computed(() => t(recovering.value ? 'recover' : registering.value ? 'create' : 'welcome'));
const open = ref(true);
const email = ref('');
const password = ref('');
const busy = ref(false);
let destination: string | undefined;
const googleIcon = import.meta.env.BASE_URL + 'google-g.svg';
const portrait = import.meta.env.BASE_URL + 'portraits/lin.png';

watch(registering, () => {
  recovering.value = false;
  password.value = '';
});

// 在登录弹窗内切换找回密码界面，保留已填邮箱。
function showRecovery(visible: boolean) {
  recovering.value = visible;
  password.value = '';
}

// 退场动画结束后才导航，避免弹窗被路由提前卸载。
function navigateAfterClose() {
  clientAuthDialog.value = null;
  if (destination) void router.push(destination);
}

// 提交表单，并返回请求登录前的页面或引导完善资料。
async function submit(event: SubmitEvent) {
  if (busy.value || recovering.value) return;
  const form = event.currentTarget as HTMLFormElement;
  const emailField = form.querySelector<HTMLInputElement>('#client-email');
  if (!emailField?.validity.valid) {
    showClientToast(t(email.value.trim() ? 'emailInvalid' : 'emailMissing'), 'error');
    return;
  }
  if (!password.value) {
    showClientToast(t('passwordMissing'), 'error');
    return;
  }
  if (registering.value && !isValidClientPassword(password.value)) {
    showClientToast(t('rule'), 'error');
    return;
  }
  busy.value = true;
  try {
    const credentials = { email: email.value.trim(), password: password.value };
    await authenticate(registering.value ? 'register' : 'login', registering.value ? {
      ...credentials, adult: true,
    } : credentials);
    password.value = '';
    const next = clientAuthDialog.value?.next;
    if (clientProfilePending.value) destination = router.currentRoute.value.name === 'discover' ? undefined : '/';
    else if (next) {
      const target = clientDestination(next);
      if (target !== '/' && target !== router.currentRoute.value.fullPath) destination = target;
    }
    open.value = false;
  } catch (failure) {
    showClientToast(failure instanceof Error ? failure.message : t('failed'), 'error');
  } finally { busy.value = false; }
}
</script>

<template>
  <ClientDialog v-model="open" :title="title" :close-label="t('close')" :busy="busy" class="auth-dialog" :class="{ 'auth-dialog-entry': !recovering }" hide-header @closed="navigateAfterClose">
    <div class="auth-layout">
      <div class="auth-portrait" aria-hidden="true">
        <img :src="portrait" alt="" />
        <span>aip</span>
      </div>
      <section class="auth-card" aria-labelledby="auth-heading">
        <h2 id="auth-heading">{{ title }}</h2>
        <div v-if="recovering" class="auth-recovery">
          <p class="auth-hint">{{ t('recoverUnavailable') }}</p>
          <ClientButton block variant="primary" @click="showRecovery(false)">{{ t('back') }}</ClientButton>
        </div>
        <form v-else novalidate @submit.prevent="submit">
          <fieldset :disabled="busy">
            <div class="auth-field ui-field ui-input-frame ui-input-with-icon">
              <span class="ui-input-prefix" aria-hidden="true"><UiIcon name="mail" :size="18" /></span>
              <EmailInput id="client-email" v-model="email" :aria-label="t('email')" :suggestions-label="t('suggestions')" required maxlength="254" autocomplete="username" :placeholder="t('email')" />
            </div>
            <div class="auth-field ui-field ui-input-frame ui-input-with-icon">
              <span class="ui-input-prefix" aria-hidden="true"><UiIcon name="lock" :size="18" /></span>
              <PasswordInput :key="registering ? 'register' : 'login'" id="client-password" v-model="password" :aria-label="t('password')" :show-label="t('showPassword')" :hide-label="t('hidePassword')"
                required :minlength="registering ? 8 : undefined" maxlength="128" :autocomplete="registering ? 'new-password' : 'current-password'" :placeholder="t('password')" />
            </div>
            <div class="auth-password-note">
              <p v-if="registering" class="auth-hint">{{ t('rule') }}</p>
              <button v-else type="button" class="ui-button ui-button-text auth-forgot" @click="showRecovery(true)">{{ t('forgot') }}</button>
            </div>
            <ClientButton block variant="primary" type="submit" :loading="busy">
              {{ t(registering ? 'create' : 'login') }}
              <template #loading>{{ t('submitting') }}</template>
            </ClientButton>
          </fieldset>
        </form>
        <div v-if="!recovering" class="auth-social">
          <span class="auth-social-divider">{{ t('or') }}</span>
          <button type="button" class="auth-google" disabled :aria-label="t('google') + ' · ' + t('unavailable')">
            <img :src="googleIcon" alt="" width="20" height="20" /> {{ t('google') }}
          </button>
        </div>
        <p v-if="!recovering" class="auth-consent" :class="{ 'auth-consent-spacer': !registering }" :aria-hidden="!registering || undefined">
          {{ t('consent') }}
        </p>
        <p v-if="!recovering" class="auth-switch">
          {{ t(registering ? 'haveAccount' : 'noAccount') }}
          <button type="button" class="ui-button ui-button-text" :disabled="busy" @click="showClientAuth(registering ? 'login' : 'register', clientAuthDialog?.next)">{{ t(registering ? 'toLogin' : 'toRegister') }}</button>
        </p>
      </section>
    </div>
  </ClientDialog>
</template>

<style scoped>
.auth-dialog { --ui-dialog-width: 760px; --ui-dialog-content-padding: 0; }
.auth-dialog :deep(.ui-dialog-panel.ui-dialog-close-only) { padding: 0; }
.auth-dialog-entry :deep(.ui-dialog-content) { flex: 0 1 auto; }
.auth-layout { display: grid; grid-template-columns: 1fr 1fr; min-height: 100%; }
.auth-dialog-entry .auth-card { justify-content: flex-start; }
.auth-portrait { position: relative; min-height: 390px; background: var(--ui-control-bg); }
.auth-portrait img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 35%; }
.auth-portrait::after { position: absolute; inset: 45% 0 0; content: ''; background: linear-gradient(transparent, #150e1bcf); }
.auth-portrait span { position: absolute; z-index: 1; inset: auto 0 24px; text-align: center; color: white; font-size: 34px; font-weight: 750; }
.auth-card { display: flex; flex-direction: column; justify-content: center; min-width: 0; padding: 46px 34px 24px; }
.auth-card h2 { margin: 0 0 18px; font-size: 23px; }
.auth-card fieldset { display: grid; gap: 12px; min-width: 0; padding: 0; margin: 0; border: 0; }
.auth-field :deep(input) { min-height: 46px; }
.auth-card fieldset p { margin: 0; }
.auth-hint, .auth-switch { font-size: 13px; }
.auth-hint { color: var(--muted); }
.auth-recovery { display: grid; gap: 18px; }
.auth-recovery p { margin: 0; }
.auth-password-note { display: flex; align-items: center; min-height: 28px; }
.auth-card .auth-forgot { min-height: 28px; padding-block: 0; margin-inline-start: auto; font-size: 13px; }
.auth-social { display: grid; gap: 10px; margin-top: 16px; }
.auth-social-divider { display: flex; align-items: center; gap: 12px; color: var(--muted); font-size: 13px; }
.auth-social-divider::before, .auth-social-divider::after { content: ''; flex: 1; height: 1px; background: var(--ui-control-border); }
.auth-card .auth-google { display: flex; align-items: center; justify-content: center; gap: 9px; min-height: 44px; border: 1px solid #d4d2d9; border-radius: 9px; background: #efedf2; color: #332d3b; opacity: .82; cursor: not-allowed; }
.auth-google img { flex: none; }
.auth-consent { margin: 14px 0 0; color: var(--muted); font-size: 12px; line-height: 1.55; text-align: center; }
.auth-consent-spacer { visibility: hidden; }
.auth-switch { margin: auto 0 0; padding-top: 12px; text-align: center; }
.auth-switch button { margin-inline-start: 4px; color: var(--purple); font-weight: 650; }
@media (max-width: 767px) {
  .auth-dialog { --ui-dialog-width: 390px; }
  .auth-layout { grid-template-columns: minmax(0, 1fr); }
  .auth-portrait { display: none; }
  .auth-card { padding: 40px 20px 22px; }
}
@media (max-height: 600px) {
  .auth-portrait { min-height: 0; }
  .auth-card { padding-block: 34px 12px; }
  .auth-card h2 { margin-bottom: 10px; }
  .auth-card fieldset { gap: 8px; }
  .auth-social { gap: 6px; margin-top: 8px; }
  .auth-consent { margin-top: 8px; }
  .auth-switch { padding-top: 4px; }
}
</style>
