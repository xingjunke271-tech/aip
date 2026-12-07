<script setup lang="ts">
import { computed,ref,useId,watch,onUnmounted } from 'vue';
import { useRoute,useRouter } from 'vue-router';
import type { ClientAlbumPhoto } from '@aip/contracts';
import ClientButton from '../../components/ClientButton.vue';
import ClientSelect from '../../components/ClientSelect.vue';
import UiIcon from '../../components/UiIcon.vue';
import ClientPhotoPreview from '../../components/ClientPhotoPreview.vue';
import { clientPhotoUrl,downloadClientPhoto,readClientAlbum } from '../../api/client-api';
import { clientLanguage } from '../../locales/client-language';
import { clientText as ct } from '../../locales/client';
import { showClientToast } from '../../state/client-toast';
import AccountEmptyState from './AccountEmptyState.vue';

const route=useRoute();
const router=useRouter();
const photos=ref<ClientAlbumPhoto[]>([]);
const characters=ref<{id:string;name:string}[]>([]);
const characterFilterId=useId();
const characterOptions=computed(()=>[
  {value:'',label:ct('全部角色')},
  ...characters.value.map(character=>({value:character.id,label:character.name})),
]);
const cursor=ref<string|null>(null);
const loading=ref(false);
const failed=ref(false);
const preview=ref<ClientAlbumPhoto>();
const open=ref(false);
let revision=0;
const selectedCharacter=computed({
  // 角色筛选以当前相册地址为准。
  get:()=>typeof route.query.characterId==='string'?route.query.characterId:'',
  // 筛选变化时同步地址并由页面重新读取相册。
  set:(value:string)=>{void router.replace({name:'account',query:{tab:'album',...(value?{characterId:value}:{})}});},
});

// 只读取当前筛选，过滤切换后忽略旧响应。
async function load(more=false){
  if(more&&(loading.value||!cursor.value))return;
  const sequence=++revision;
  const character=selectedCharacter.value||undefined;
  const before=more?cursor.value??undefined:undefined;
  if(!more){photos.value=[];cursor.value=null;}
  loading.value=true;
  failed.value=false;
  try{
    const result=await readClientAlbum(character,before);
    if(sequence!==revision)return;
    photos.value=[...photos.value,...result.data];
    if(result.characters)characters.value=result.characters;
    cursor.value=result.pagination.nextCursor;
  }catch{
    if(sequence!==revision)return;
    if(more)showClientToast(ct('相册加载失败'),'error');
    else failed.value=true;
  }finally{if(sequence===revision)loading.value=false;}
}
watch(selectedCharacter,()=>void load(),{immediate:true});
onUnmounted(()=>{revision++;});

// 触发相册原图下载，失败时保留列表并提示。
async function download(id:string){
  try{await downloadClientPhoto(id);}
  catch{showClientToast(ct('照片读取失败，请重试'),'error');}
}
</script>

<template>
  <section class="ui-stack" :aria-label="ct('心动相册')">
    <div v-if="characters.length||route.query.characterId" class="ui-field album-filter">
      <label :for="characterFilterId">{{ ct('按角色筛选') }}</label>
      <ClientSelect :id="characterFilterId" v-model="selectedCharacter" :label="ct('按角色筛选')" :options="characterOptions" />
    </div>
    <p v-if="loading&&!photos.length" role="status">{{ ct('正在加载…') }}</p>
    <div v-else-if="failed">
      <p class="client-error" role="alert">{{ ct('相册加载失败') }}</p>
      <ClientButton variant="text" @click="load()">{{ ct('重试') }}</ClientButton>
    </div>
    <AccountEmptyState v-else-if="!photos.length" icon="image"
      :title="selectedCharacter ? ct('该角色暂无照片') : ct('还没有照片')"
      :description="selectedCharacter ? undefined : ct('聊天中生成并解锁的照片会收录在这里。')">
      <ClientButton v-if="selectedCharacter" @click="selectedCharacter=''">{{ ct('查看全部照片') }}</ClientButton>
      <RouterLink v-else :to="{name:'chat'}" class="ui-button">{{ ct('去聊天') }} <UiIcon name="arrow" :size="16" /></RouterLink>
    </AccountEmptyState>
    <div v-else class="album-grid">
      <article v-for="photo in photos" :key="photo.id" class="ui-panel album-item">
        <button type="button" :aria-label="ct('查看照片')+' · '+photo.description" @click="preview=photo;open=true">
          <img :src="clientPhotoUrl(photo.id)" :alt="photo.description" loading="lazy" />
        </button>
        <div class="album-info">
          <span><strong>{{ photo.characterName }}</strong><br /><small>{{ new Date(photo.finishedAt).toLocaleDateString(clientLanguage) }}</small></span>
          <ClientButton :action="()=>download(photo.id)" class="ui-button-icon" :aria-label="ct('下载照片')"><UiIcon name="download" :size="16" /></ClientButton>
        </div>
      </article>
    </div>
    <ClientButton v-if="cursor" variant="text" :disabled="loading" @click="load(true)">{{ ct('加载更多') }}</ClientButton>
    <ClientPhotoPreview v-if="preview" v-model="open" :id="preview.id" :description="preview.description" />
  </section>
</template>

<style scoped>
.album-filter{max-width:240px}
.album-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,140px),1fr));gap:12px}
.album-item{min-width:0;overflow:hidden;padding:0}
.album-item>button{display:block;width:100%;padding:0;border:0;background:var(--surface);color:var(--text)}
.album-item img{display:block;width:100%;aspect-ratio:3/4;object-fit:cover}
.album-info{display:flex;justify-content:space-between;align-items:center;gap:6px;padding:6px 8px;overflow-wrap:anywhere}
.album-info button{flex:none}
</style>
