<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { ClientPrivateCompanion } from '@aip/contracts';
import { newClientRequestId, readClientMarket, submitClientMarketAction } from '../../api/client-api';
import ClientButton from '../../components/ClientButton.vue';
import ClientDialog from '../../components/ClientDialog.vue';
import UiIcon from '../../components/UiIcon.vue';
import { clientText as ct } from '../../locales/client';
import { showClientCommerce } from '../../state/client-commerce-dialog';

const props = defineProps<{ companion:ClientPrivateCompanion }>();
const emit = defineEmits<{ sold:[] }>();
const open = defineModel<boolean>({ required:true });
const seller = ref<boolean>();
const price = ref<number>();
const loading = ref(false);
const selling = ref(false);
const loadError = ref('');
const saleError = ref('');
let revision = 0;
let request: { characterId:string; price:number; id:string } | undefined;
const canSubmit = computed(() => seller.value===true && typeof price.value==='number'
  && Number.isInteger(price.value) && price.value>=1 && price.value<=100000000);

// 查询与挂牌接口一致的卖家资格。
async function load() {
  if (loading.value) return;
  const current = revision;
  loading.value=true;
  loadError.value='';
  try {
    const result=await readClientMarket('mine',1,'all');
    if (current===revision) seller.value=result.seller;
  } catch (failure) {
    if (current===revision) loadError.value=failure instanceof Error?failure.message:ct('加载失败');
  } finally {
    if (current===revision) loading.value=false;
  }
}

watch(open, value=>{
  revision++;
  if (!value) return;
  seller.value=undefined;
  price.value=undefined;
  loading.value=false;
  loadError.value='';
  saleError.value='';
  request=undefined;
  void load();
},{immediate:true});

// 挂牌失败时保留表单，重试相同角色与价格时复用请求编号。
async function sell() {
  if (!canSubmit.value || selling.value) return;
  const characterId=props.companion.characterId;
  const amount=price.value!;
  if (request?.characterId!==characterId || request.price!==amount) request={characterId,price:amount,id:newClientRequestId()};
  selling.value=true;
  saleError.value='';
  try {
    await submitClientMarketAction(request.id,{kind:'list',characterId,price:amount});
  } catch (failure) {
    saleError.value=failure instanceof Error?failure.message:ct('操作失败，请稍后重试。');
    return;
  } finally { selling.value=false; }
  open.value=false;
  emit('sold');
}

// 从出售弹窗转到会员权益。
function openMembership() {
  open.value=false;
  showClientCommerce('membership');
}
</script>

<template>
  <ClientDialog v-model="open" :title="ct('出售私人伴侣')" :busy="selling">
    <form class="companion-sale-form" @submit.prevent="sell">
      <p v-if="loading" class="client-muted" role="status">{{ ct('正在加载…') }}</p>
      <p v-else-if="loadError" class="client-error" role="alert">
        {{ loadError }} <ClientButton variant="text" size="small" @click="load">{{ ct('重试') }}</ClientButton>
      </p>
      <div class="companion-sale-character">
        <span class="ui-avatar" aria-hidden="true">
          <img v-if="companion.coverUrl" :src="companion.coverUrl" alt="" />
          <template v-else>{{ companion.name.slice(0,1) }}</template>
        </span>
        <div><strong>{{ companion.name }}</strong><p class="client-muted">{{ ct('好感度') }} 100.0%</p></div>
      </div>
      <label class="ui-field">
        <span>{{ ct('出售价格（星币）') }}</span>
        <input v-model.number="price" type="number" min="1" max="100000000" step="1" inputmode="numeric" required :disabled="selling" />
      </label>
      <p class="ui-notice">{{ ct('挂牌期间可以继续聊天，也可随时撤回。聊天、记忆与相册不会转交。') }}</p>
      <p v-if="seller===false" class="client-muted">{{ ct('出售角色需要 PLUS ×5。') }}</p>
      <p v-if="saleError" class="client-error" role="alert">{{ saleError }}</p>
      <div class="companion-sale-actions">
        <ClientButton :disabled="selling" @click="open=false">{{ ct('取消') }}</ClientButton>
        <ClientButton v-if="seller===false" variant="gold" @click="openMembership">{{ ct('对比会员权益') }}</ClientButton>
        <ClientButton v-else type="submit" variant="primary" :disabled="!canSubmit" :loading="selling">{{ ct('确认出售') }}</ClientButton>
      </div>
    </form>
  </ClientDialog>
</template>

<style scoped>
.companion-sale-form { display:grid; gap:12px; }
.companion-sale-form p { margin:0; }
.companion-sale-character { display:flex; align-items:center; gap:10px; }
.companion-sale-character .ui-avatar { width:44px; height:44px; flex:none; }
.companion-sale-actions { display:flex; justify-content:flex-end; gap:8px; }
</style>
