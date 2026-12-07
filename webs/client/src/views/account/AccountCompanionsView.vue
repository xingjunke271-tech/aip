<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import type { ClientPrivateCompanion } from '@aip/contracts';
import { listPrivateCompanions } from '../../api/client-api';
import { clientText as ct } from '../../locales/client';
import ClientButton from '../../components/ClientButton.vue';
import UiIcon from '../../components/UiIcon.vue';
import AccountEmptyState from './AccountEmptyState.vue';
import CharacterSaleDialog from '../market/CharacterSaleDialog.vue';

const companions = ref<ClientPrivateCompanion[]>([]);
const nextPage = ref<number|null>(1);
const loading = ref(false);
const error = ref('');
const router = useRouter();
const saleOpen = ref(false);
const saleTarget = ref<ClientPrivateCompanion>();

// 加载持有列表，翻页失败时保留已读取的角色。
async function load() {
  if (loading.value || nextPage.value===null) return;
  loading.value=true;
  error.value='';
  try {
    const {data,pagination}=await listPrivateCompanions(nextPage.value);
    companions.value.push(...data);
    nextPage.value=pagination.nextPage;
  } catch(failure) {
    error.value=failure instanceof Error ? failure.message : ct('加载失败');
  } finally { loading.value=false; }
}

onMounted(load);

// 在持有列表打开选中角色的出售弹窗。
function openSale(item:ClientPrivateCompanion) {
  saleTarget.value=item;
  saleOpen.value=true;
}
</script>

<template>
  <section class="private-companions" :aria-label="ct('私人伴侣')">
    <div v-if="companions.length" class="companion-list">
      <article v-for="item in companions" :key="item.characterId" class="ui-panel companion-card">
        <div class="companion-cover">
          <img v-if="item.coverUrl" :src="item.coverUrl" alt="" loading="lazy" />
          <UiIcon v-else name="user" :size="32" aria-hidden="true" />
        </div>
        <div class="companion-content">
          <span class="ui-tag ui-tone-gold"><UiIcon name="crown" :size="13" /> {{ ct(item.listed?'已挂牌':'私人伴侣') }}</span>
          <h2>{{ item.name }}</h2>
          <p v-if="item.occupation" class="client-muted">{{ item.occupation }}</p>
          <blockquote v-if="item.signature">{{ item.signature }}</blockquote>
          <div class="companion-progress">
            <span>{{ ct('好感度') }} <strong>100 / 100</strong></span>
            <span><UiIcon name="check" :size="14" /> {{ ct('角色功能全部解锁') }}</span>
          </div>
          <div class="companion-progress-bar" aria-hidden="true"></div>
          <div class="companion-actions">
            <RouterLink v-if="item.canSend" :to="{name:'chat',params:{id:item.characterId}}" class="ui-button ui-button-small ui-button-primary">{{ ct('继续陪伴') }} <UiIcon name="chat" :size="15" /></RouterLink>
            <RouterLink v-if="item.listed" :to="{name:'market',query:{tab:'mine'}}" class="ui-button ui-button-small">{{ ct('我的挂牌') }}</RouterLink>
            <ClientButton v-else-if="item.canSend" size="small" aria-haspopup="dialog" @click="openSale(item)">{{ ct('出售角色') }}</ClientButton>
          </div>
        </div>
      </article>
    </div>
    <p v-if="loading" class="client-muted" role="status">{{ ct('正在加载…') }}</p>
    <div v-else-if="error" class="client-error" role="alert">{{ error }} <ClientButton variant="text" @click="load">{{ ct('重试') }}</ClientButton></div>
    <AccountEmptyState v-else-if="!companions.length" icon="heart" :title="ct('暂无私人伴侣')"
      :description="ct('好感度达到 100% 后，可在聊天中消耗 1 张心动券升级。')">
      <RouterLink :to="{name:'discover'}" class="ui-button">{{ ct('去发现角色') }} <UiIcon name="arrow" :size="16" /></RouterLink>
    </AccountEmptyState>
    <ClientButton v-else-if="nextPage!==null" variant="text" @click="load">{{ ct('加载更多') }}</ClientButton>
    <CharacterSaleDialog v-if="saleTarget" v-model="saleOpen" :companion="saleTarget" @sold="router.push({name:'market',query:{tab:'mine'}})" />
  </section>
</template>

<style scoped>
.private-companions { display:grid; gap:12px; }
.private-companions p { margin:0; }
.private-companions > button { justify-self:center; }
.companion-list { display:grid; grid-template-columns:repeat(auto-fill,minmax(min(100%,400px),1fr)); gap:16px; }
.companion-card { display:grid; grid-template-columns:39% minmax(0,1fr); min-height:270px; padding:0; overflow:hidden; background:var(--ui-panel-raised); }
.companion-cover { position:relative; display:grid; place-items:center; background:var(--surface); color:var(--muted); }
.companion-cover img { position:absolute; width:100%; height:100%; object-fit:cover; object-position:50% 25%; }
.companion-content { display:grid; align-content:center; justify-items:start; gap:9px; min-width:0; padding:clamp(12px,2vw,22px); }
.companion-content h2 { margin:0; overflow-wrap:anywhere; }
.companion-content blockquote { margin:0; color:var(--muted); overflow-wrap:anywhere; }
.companion-progress,.companion-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.companion-progress { color:var(--gold); font-size:12px; }
.companion-progress-bar { width:100%; height:4px; border-radius:999px; background:var(--gold); }
</style>
