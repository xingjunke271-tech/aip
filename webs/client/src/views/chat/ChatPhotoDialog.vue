<script setup lang="ts">
import { computed,onUnmounted,ref,useId,watch } from 'vue';
import type { ClientChatMessage,ClientChatPhotoOffer,ClientChatPhotoSelection } from '@aip/contracts';
import ClientDialog from '../../components/ClientDialog.vue';
import ClientButton from '../../components/ClientButton.vue';
import ClientSelect from '../../components/ClientSelect.vue';
import { accountRealtime,refreshClientOverview,updateClientOverview } from '../../state/client-account-state';
import { newClientRequestId,readClientPhotoOffer,submitClientPhoto } from '../../api/client-api';
import { showClientToast } from '../../state/client-toast';
import { clientText as ct } from '../../locales/client';

const props=defineProps<{characterId:string;characterName:string;card?:ClientChatMessage;privateMode?:boolean}>();
const open=defineModel<boolean>({required:true});
const emit=defineEmits<{submitted:[message:ClientChatMessage,actionMessage?:ClientChatMessage]}>();
const offer=ref<ClientChatPhotoOffer>();
const presetId=ref('');
const photoModeId=useId();
const photoModes=computed(()=>[
  {value:'',label:ct('自定义描述')},
  ...(offer.value?.presets.map(preset=>({value:preset.id,label:preset.name}))??[]),
]);
const custom=ref('');
const loading=ref(false);
const busy=ref(false);
const loadError=ref(false);
const unlocking=ref(false);
let sequence=0;
let attempt:{key:string;id:string}|undefined;
const tickets=computed(()=>accountRealtime.value?.assets.tickets);
const selection=computed<ClientChatPhotoSelection|undefined>(()=>{
  if(props.card)return {kind:'card',photoId:props.card.id};
  if(presetId.value)return {kind:'preset',presetId:presetId.value};
  if(custom.value.trim())return {kind:'custom',description:custom.value.trim()};
});
const presetDescription=computed(()=>offer.value?.presets.find(item=>item.id===presetId.value)?.description);
const low=computed(()=>offer.value&&tickets.value!==undefined&&tickets.value<offer.value.cost);

// 每次打开重新读取有效报价，忽略关闭后到达的响应。
async function load(){
  const id=++sequence;
  loading.value=true;
  loadError.value=false;
  offer.value=undefined;
  void refreshClientOverview();
  try{
    const {data}=await readClientPhotoOffer(props.characterId);
    if(id===sequence){
      if(!data.eligible){
        open.value=false;
        showClientToast(ct('好感度达到 30% 后可拍照'));
        return;
      }
      offer.value=data;
      if(presetId.value&&!data.presets.some(preset=>preset.id===presetId.value))presetId.value='';
    }
  }catch{if(id===sequence)loadError.value=true;}
  finally{if(id===sequence)loading.value=false;}
}
watch([open,()=>props.card?.photo],([visible,status],[wasVisible])=>{
  if(visible&&!wasVisible){
    unlocking.value=status==='locked';
    presetId.value='';
    custom.value='';
    attempt=undefined;
    void load();
  }else if(!visible&&wasVisible)sequence++;
  else if(visible&&unlocking.value&&status!=='locked'&&!busy.value)open.value=false;
},{immediate:true});
onUnmounted(()=>{sequence++;});

// 确认当前方案，网络失败后原样重试仍使用同一请求标识。
async function confirm(){
  const current=offer.value;
  const choice=selection.value;
  if(busy.value||!choice||!current?.available||low.value)return;
  const key=JSON.stringify([current.version,choice]);
  if(attempt?.key!==key)attempt={key,id:newClientRequestId()};
  busy.value=true;
  try{
    const id=attempt.id;
    const {data,actionMessage}=await updateClientOverview(()=>submitClientPhoto(props.characterId,id,current.version,choice,props.privateMode));
    emit('submitted',data,actionMessage);
    open.value=false;
  }catch(error){
    showClientToast(error instanceof Error?error.message:ct('照片提交失败，请重试'),'error');
    const code=(error as {code?:string})?.code;
    if(code==='photoLocked')open.value=false;
    else if(code==='priceChanged')await load();
  }finally{busy.value=false;}
}
</script>

<template>
  <ClientDialog v-model="open" :title="unlocking ? ct('解锁图片') : card ? ct('确认照片') : ct('拍照')" :busy="busy">
    <div class="ui-stack">
      <strong v-if="!unlocking">{{ characterName }}</strong>
      <p v-if="loading" role="status">{{ ct('正在加载…') }}</p>
      <div v-else-if="loadError">
        <p class="client-error" role="alert">{{ ct('拍照配置加载失败') }}</p>
        <ClientButton variant="text" @click="load">{{ ct('重试') }}</ClientButton>
      </div>
      <template v-else-if="offer">
        <p v-if="!offer.available">{{ ct('当前角色暂不可拍照') }}</p>
        <template v-else>
          <template v-if="!card">
            <div v-if="offer.presets.length" class="ui-field">
              <label :for="photoModeId">{{ ct('拍摄方式') }}</label>
              <ClientSelect :id="photoModeId" v-model="presetId" :label="ct('拍摄方式')" :options="photoModes" :disabled="busy" />
            </div>
            <label v-if="!presetId" class="ui-field">
              {{ ct('想拍什么？') }}
              <textarea v-model="custom" :disabled="busy" maxlength="500" rows="3" :placeholder="ct('例如：傍晚在书店门口，穿米色外套，半身照')" />
            </label>
          </template>
          <p v-if="!card&&presetDescription">{{ presetDescription }}</p>
          <p>{{ ct('消耗 {0} 张心动券',offer.cost) }}<template v-if="tickets!==undefined"> · {{ ct('可用 {0} 张',tickets) }}</template></p>
          <RouterLink v-if="low" :to="{name:'account'}" class="ui-button ui-button-text" @click="open=false">{{ ct('心动券不足，去购买') }}</RouterLink>
        </template>
      </template>
    </div>
    <template v-if="unlocking||offer?.available" #footer>
      <ClientButton v-if="unlocking" :disabled="busy" @click="open=false">{{ ct('取消') }}</ClientButton>
      <ClientButton variant="primary" :loading="busy" :disabled="!selection||!offer?.available||!!low" @click="confirm">{{ unlocking ? ct('确认') : ct('确认生成') }}</ClientButton>
    </template>
  </ClientDialog>
</template>
