<script setup lang="ts">
import { computed,ref,watch } from 'vue';
import { newClientRequestId,submitClientMarketAction } from '../../api/client-api';
import ClientButton from '../../components/ClientButton.vue';
import ClientDialog from '../../components/ClientDialog.vue';
import { clientText as ct } from '../../locales/client';
import { accountRealtime } from '../../state/client-account-state';
import { showClientCommerce } from '../../state/client-commerce-dialog';
import { clientPurchaseTarget } from '../../state/client-purchase-dialog';
import { showClientToast } from '../../state/client-toast';

const price=ref<number>();
const note=ref('');
const characterName=ref('');
const busy=ref(false);
const error=ref('');
let operation:{price:number;note:string;id:string}|undefined;
const open=computed({
  get:()=>!!clientPurchaseTarget.value,
  set:(value:boolean)=>{if(!value&&!busy.value)clientPurchaseTarget.value=undefined;},
});
const needsMembership=computed(()=>accountRealtime.value?.membership===null);
const validPrice=computed(()=>typeof price.value==='number'&&Number.isInteger(price.value)&&price.value>=1&&price.value<=100000000);

watch(clientPurchaseTarget,target=>{
  if(!target)return;
  characterName.value=target.name;
  price.value=undefined;
  note.value='';
  error.value='';
  operation=undefined;
});

// 提交失败时保留表单，相同报价和备注的重试复用请求编号。
async function submit() {
  const target=clientPurchaseTarget.value;
  if(!target||busy.value||needsMembership.value||!validPrice.value)return;
  const amount=price.value!;
  const message=note.value;
  if(operation?.price!==amount||operation.note!==message)operation={price:amount,note:message,id:newClientRequestId()};
  busy.value=true;
  error.value='';
  try {
    await submitClientMarketAction(operation.id,{kind:'request',characterId:target.id,price:amount,note:message});
    if(clientPurchaseTarget.value===target){
      showClientToast(ct('购买申请已提交'),'success');
      clientPurchaseTarget.value=undefined;
    }
  } catch(failure) {
    if(clientPurchaseTarget.value===target)error.value=failure instanceof Error?failure.message:ct('操作失败，请稍后再试。');
  } finally {busy.value=false;}
}
</script>

<template>
  <ClientDialog v-model="open" :title="ct('申请购买')" :busy="busy">
    <form class="ui-stack" @submit.prevent="submit">
      <strong>{{ characterName }}</strong>
      <label class="ui-field">
        <span>{{ ct('意向价格（星币）') }}</span>
        <input v-model.number="price" type="number" min="1" max="100000000" step="1" inputmode="numeric" required :disabled="busy" />
      </label>
      <label class="ui-field">
        <span>{{ ct('备注') }}</span>
        <textarea v-model="note" maxlength="300" rows="3" :disabled="busy"></textarea>
      </label>
      <p v-if="error" class="client-error" role="alert">{{ error }}</p>
      <div class="ui-row purchase-request-actions">
        <ClientButton :disabled="busy" @click="open=false">{{ ct('取消') }}</ClientButton>
        <ClientButton v-if="needsMembership" variant="gold" @click="showClientCommerce('membership')">{{ ct('对比会员权益') }}</ClientButton>
        <ClientButton v-else type="submit" variant="primary" :disabled="!validPrice" :loading="busy">{{ ct('确认') }}</ClientButton>
      </div>
    </form>
  </ClientDialog>
</template>

<style scoped>
.client-error { margin:0; }
.purchase-request-actions { justify-content:flex-end; }
</style>
