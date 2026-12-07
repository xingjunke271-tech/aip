<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import type { PublicCharacter } from '@aip/contracts';
import ClientButton from '../../components/ClientButton.vue';
import ClientDialog from '../../components/ClientDialog.vue';
import UiIcon from '../../components/UiIcon.vue';
import { discoveryRegion, discoveryText as t } from '../../locales/discovery';
import { clientText as ct } from '../../locales/client';
import { showClientPurchase } from '../../state/client-purchase-dialog';

const props=defineProps<{character:PublicCharacter|null; signedIn:boolean}>();
const open=defineModel<boolean>({required:true});
const router=useRouter();
const coverFailed=ref(false);
const region=computed(()=>discoveryRegion(props.character?.countryRegion??null));
const initial=computed(()=>Array.from(props.character?.name.trim()??'')[0]);
let chatTarget:string|undefined;

watch(()=>[props.character?.id,props.character?.coverUrl],()=>{coverFailed.value=false;});

// 先结束资料弹窗的退场，再进入聊天或打开登录。
function startChat() {
  if (!props.character || !open.value) return;
  chatTarget=props.character.id;
  open.value=false;
}

// 保留选中角色，交由聊天路由处理登录和回跳。
function afterClose() {
  const id=chatTarget;
  chatTarget=undefined;
  if (id) void router.push({name:'chat',params:{id}});
}
</script>

<template>
  <ClientDialog v-model="open" class="character-profile-dialog" hide-header
    :title="character?.name || t('profile')" :close-label="t('close')" @closed="afterClose">
    <div v-if="character" class="character-profile">
      <div class="profile-portrait" aria-hidden="true">
        <img v-if="character.coverUrl && !coverFailed" :src="character.coverUrl" alt="" @error="coverFailed=true">
        <span v-else class="profile-initial">{{ initial }}</span>
      </div>
      <div class="profile-information">
        <h2>{{ character.name }}</h2>
        <p v-if="character.occupation" class="profile-occupation">{{ character.occupation }}</p>
        <ul v-if="Number.isFinite(character.age) || region" class="profile-meta">
          <li v-if="Number.isFinite(character.age)">{{ t('age',{age:character.age}) }}</li>
          <li v-if="region"><UiIcon name="globe" :size="14" /> {{ region }}</li>
        </ul>
        <blockquote v-if="character.signature?.trim()" class="profile-signature">{{ character.signature }}</blockquote>
      </div>
    </div>
    <template v-if="character" #footer>
      <ClientButton v-if="!character.canChat" aria-haspopup="dialog" @click="showClientPurchase(character)">{{ ct('申请购买') }}</ClientButton>
      <ClientButton variant="primary" class="profile-chat" @click="startChat">
        <UiIcon name="chat" :size="18" />{{ t(!character.canChat?'viewChat':signedIn?'chat':'signInChat') }}
      </ClientButton>
    </template>
  </ClientDialog>
</template>

<style scoped>
.character-profile-dialog { --ui-dialog-width:660px; --ui-dialog-content-padding:0; }
.character-profile-dialog :deep(.ui-dialog-panel.ui-dialog-close-only) { padding:0; }
.character-profile-dialog :deep(.ui-dialog-footer) {
  padding:12px 20px 16px;
  padding-bottom:max(16px,env(safe-area-inset-bottom,0px));
  border-top:1px solid var(--ui-control-border);
}
.character-profile {
  display:grid;
  grid-template-columns:minmax(0,2fr) minmax(0,3fr);
  gap:24px;
  align-items:center;
  padding:18px 20px;
}
.profile-portrait {
  position:relative;
  display:grid;
  place-items:center;
  overflow:hidden;
  min-width:0;
  aspect-ratio:3/4;
  border-radius:12px;
  background:radial-gradient(ellipse at 50% 35%,#534067 0%,#2e243d 52%,#1b1622 100%);
}
.profile-portrait img { position:absolute; inset:0; display:block; width:100%; height:100%; object-fit:cover; object-position:50% 32%; }
.profile-initial { color:var(--purple); font-size:clamp(38px,10vw,76px); font-weight:500; }
.profile-information { min-width:0; padding:30px 18px 16px 0; overflow-wrap:anywhere; }
.profile-information h2 { margin:0; font-size:clamp(25px,4vw,34px); line-height:1.2; }
.profile-occupation { margin:6px 0 0; color:var(--muted); }
.profile-meta { display:flex; flex-wrap:wrap; gap:6px; list-style:none; padding:0; margin:12px 0 0; }
.profile-meta li { display:inline-flex; align-items:center; gap:5px; padding:4px 8px; border:1px solid var(--ui-control-border); border-radius:7px; background:#19161d66; color:var(--muted); font-size:12px; }
.profile-meta svg { flex:none; }
.profile-signature { margin:18px 0 0; padding:2px 0 2px 12px; border-inline-start:2px solid var(--purple); color:var(--text); font-size:15px; line-height:1.65; white-space:pre-line; }
.profile-chat { min-width:156px; }
@media (max-width:600px) {
  .character-profile { grid-template-columns:minmax(0,1fr); gap:0; padding:14px 14px 0; }
  .profile-portrait { aspect-ratio:auto; block-size:min(36vh,270px); block-size:min(36dvh,270px); }
  .profile-portrait img { object-fit:contain; }
  .profile-information { padding:14px 4px 17px; }
  .profile-signature { margin-top:13px; }
  .character-profile-dialog :deep(.ui-dialog-footer) { padding-inline:14px; }
  .profile-chat { width:100%; min-width:0; }
}
</style>
