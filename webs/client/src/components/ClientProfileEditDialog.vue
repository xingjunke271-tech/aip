<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { clientAccount, updateClientProfile } from '../api/client-api';
import { showClientToast } from '../state/client-toast';
import { discoveryText as t } from '../locales/discovery';
import ClientAccountAvatar from './ClientAccountAvatar.vue';
import ClientButton from './ClientButton.vue';
import ClientChoiceGroup from './ClientChoiceGroup.vue';
import ClientDialog from './ClientDialog.vue';
import ClientImagePicker from './ClientImagePicker.vue';
import ClientInput from './ClientInput.vue';

const open = defineModel<boolean>({ required: true });
const nickname = ref('');
const gender = ref<string>('');
const pictures = ref<File[]>([]);
const busy = ref(false);
const checking = ref(false);
const cropping = ref(false);
const crop = shallowRef<{ file: File; image: HTMLImageElement }>();
const position = ref(50);
const wide = computed(() => !!crop.value && crop.value.image.naturalWidth > crop.value.image.naturalHeight);
const nicknameError = ref('');
const changed = computed(() => nickname.value.trim() !== (clientAccount.value?.nickname ?? '')
  || gender.value !== (clientAccount.value?.gender ?? '') || !!pictures.value.length);

watch(open, shown => {
  if (!shown) return;
  nickname.value = clientAccount.value?.nickname ?? '';
  gender.value = clientAccount.value?.gender ?? '';
  pictures.value = [];
  nicknameError.value = '';
});

// 从已选图片读取尺寸，只有非正方形需要裁剪。
watch(() => pictures.value[0], (file, _previous, dispose) => {
  crop.value = undefined;
  checking.value = !!file;
  if (!file) return;
  const image = new Image();
  const url = URL.createObjectURL(file);
  dispose(() => {
    image.onload = null;
    image.onerror = null;
    URL.revokeObjectURL(url);
  });
  image.onload = () => {
    checking.value = false;
    if (image.naturalWidth !== image.naturalHeight) {
      position.value = 50;
      crop.value = { file, image };
    }
  };
  image.onerror = () => {
    pictures.value = [];
    showClientToast(t('avatarUnreadable'), 'error');
  };
  image.src = url;
});

// 按预览中的位置裁出正方形，等待用户保存时再上传。
async function confirmCrop() {
  if (!crop.value || cropping.value) return;
  const current = crop.value;
  const { file, image } = current;
  const { naturalWidth: width, naturalHeight: height } = image;
  const edge = Math.min(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.min(edge, 512);
  const context = canvas.getContext('2d');
  if (!context) { showClientToast(t('avatarUnreadable'), 'error'); return; }
  cropping.value = true;
  try {
    const offset = position.value / 100;
    context.drawImage(image, (width-edge)*offset, (height-edge)*offset, edge, edge, 0, 0, canvas.width, canvas.height);
    const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    const output = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, .92));
    if (!output) throw new Error();
    if (crop.value === current && open.value) {
      pictures.value = [new File([output], type === 'image/jpeg' ? 'avatar.jpg' : 'avatar.png', { type })];
    }
  } catch { showClientToast(t('avatarUnreadable'), 'error'); }
  finally { cropping.value = false; }
}

// 保存成功后关闭弹窗，失败保留输入和待上传头像。
async function save() {
  if (busy.value || checking.value || crop.value || !changed.value) return;
  const name = nickname.value.trim();
  const selectedGender = gender.value;
  if (selectedGender !== '男' && selectedGender !== '女') return;
  if (!name) { nicknameError.value = t('enterNickname'); return; }
  busy.value = true;
  try {
    await updateClientProfile({ nickname: name, gender: selectedGender }, pictures.value[0]);
    open.value = false;
    showClientToast(t('profileSaved'), 'success');
  } catch (failure) {
    showClientToast(failure instanceof Error ? failure.message : t('saveFailed'), 'error');
  } finally { busy.value = false; }
}
</script>

<template>
  <ClientDialog v-model="open" :title="t(crop ? 'cropAvatar' : 'editProfile')" :close-label="t('close')" :busy="busy || cropping" persistent @closed="pictures=[]">
    <div v-if="crop" class="profile-edit-form">
      <img class="profile-crop-frame" :src="crop.image.src" :alt="t('cropPreview')"
        :style="{ objectPosition: wide ? position + '% 50%' : '50% ' + position + '%' }">
      <div class="ui-field">
        <label for="avatar-crop-position">{{ t(wide ? 'cropHorizontal' : 'cropVertical') }}</label>
        <input id="avatar-crop-position" v-model.number="position" type="range" min="0" max="100" :disabled="cropping">
      </div>
    </div>
    <form v-else id="account-profile-form" class="profile-edit-form" novalidate @submit.prevent="save">
      <div class="profile-photo">
        <ClientAccountAvatar v-if="!pictures.length" class="profile-photo-current" />
        <ClientImagePicker id="profile-avatar" v-model="pictures" :max-files="1" :max-size-mb="2" :label="t('changeAvatar')" :disabled="busy || checking" />
      </div>
      <div class="ui-field">
        <label for="profile-nickname">{{ t('nickname') }}</label>
        <ClientInput id="profile-nickname" v-model="nickname" required maxlength="20" autocomplete="nickname" :disabled="busy"
          :placeholder="t('enterNickname')" :aria-invalid="!!nicknameError"
          :aria-describedby="nicknameError ? 'profile-nickname-error' : undefined" @input="nicknameError=''" />
        <small v-if="nicknameError" id="profile-nickname-error" class="client-error" role="alert">{{ nicknameError }}</small>
      </div>
      <ClientChoiceGroup v-model="gender" :label="t('gender')" :disabled="busy" required
        :options="[{ value: '女', label: t('woman') }, { value: '男', label: t('man') }]" />
    </form>
    <template #footer>
      <template v-if="crop">
        <ClientButton :disabled="cropping" @click="pictures=[]">{{ t('cancelEdit') }}</ClientButton>
        <ClientButton variant="primary" :loading="cropping" @click="confirmCrop">{{ t('applyCrop') }}</ClientButton>
      </template>
      <template v-else>
        <ClientButton :disabled="busy" @click="open=false">{{ t('cancelEdit') }}</ClientButton>
        <ClientButton variant="primary" type="submit" form="account-profile-form" :disabled="!changed || !gender || checking" :loading="busy">{{ t('save') }}</ClientButton>
      </template>
    </template>
  </ClientDialog>
</template>

<style scoped>
.profile-edit-form { display: grid; gap: 16px; }
.profile-photo { display: flex; align-items: flex-start; gap: 12px; }
.profile-photo-current { width: 56px; height: 56px; font-size: 22px; }
.profile-photo :deep(.client-image-picker) { flex: 1; min-width: 0; }
.profile-crop-frame { width: min(100%, 224px); aspect-ratio: 1; object-fit: cover; justify-self: center; border-radius: 10px; background: var(--ui-panel-raised); }
.profile-edit-form #avatar-crop-position { padding: 0; border: 0; background: none; accent-color: var(--purple); }
</style>
