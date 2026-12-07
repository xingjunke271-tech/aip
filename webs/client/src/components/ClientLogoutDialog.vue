<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { clientAccount, endClientSession } from '../api/client-api';
import { showClientToast } from '../state/client-toast';
import { clientText as ct } from '../locales/client';
import ClientButton from './ClientButton.vue';
import ClientDialog from './ClientDialog.vue';

const open = defineModel<boolean>({ required: true });
const router = useRouter();
const busy = ref(false);
watch(() => clientAccount.value?.id, () => { open.value = false; });

// 确认后撤销当前会话并返回发现首页。
async function logout() {
  if (busy.value) return;
  busy.value = true;
  try {
    await endClientSession();
    open.value = false;
    await router.replace({ name: 'discover' });
  } catch (failure) {
    showClientToast(failure instanceof Error ? failure.message : ct('退出失败，请重试'), 'error');
  } finally { busy.value = false; }
}
</script>

<template>
  <ClientDialog v-model="open" :title="ct('退出登录')" :busy="busy">
    <p class="client-muted">{{ ct('确定退出当前账号？') }}</p>
    <template #footer>
      <ClientButton :disabled="busy" @click="open=false">{{ ct('取消') }}</ClientButton>
      <ClientButton variant="primary" :loading="busy" @click="logout">{{ ct('退出登录') }}</ClientButton>
    </template>
  </ClientDialog>
</template>
