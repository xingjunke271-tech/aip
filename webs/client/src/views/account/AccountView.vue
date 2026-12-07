<script setup lang="ts">
import { clientText as ct } from '../../locales/client';

import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { clientAccount } from '../../api/client-api';
import { accountOverview, accountRealtime, refreshClientOverview } from '../../state/client-account-state';
import { showClientCommerce } from '../../state/client-commerce-dialog';
import { clientLanguage } from '../../locales/client-language';
import { discoveryText as t } from '../../locales/discovery';
import ClientAccountAvatar from '../../components/ClientAccountAvatar.vue';
import ClientAssetsPanel from '../../components/ClientAssetsPanel.vue';
import ClientProfileEditDialog from '../../components/ClientProfileEditDialog.vue';
import CommerceOrdersView from './CommerceOrdersView.vue';
import AccountAlbumView from './AccountAlbumView.vue';
import AccountCompanionsView from './AccountCompanionsView.vue';
import ClientButton from '../../components/ClientButton.vue';
import ClientLogoutDialog from '../../components/ClientLogoutDialog.vue';
import UiIcon from '../../components/UiIcon.vue';

const route = useRoute();
const logoutOpen=ref(false);
const profileOpen=ref(false);
const activeTab=computed(()=>route.name==='commerce-orders'?'orders'
  :route.query.tab==='album'||route.query.tab==='companions'?route.query.tab:'bag');
const displayName=computed(()=>clientAccount.value?.nickname?.trim()||ct('个人中心'));
const membership=computed(()=>accountOverview.value?.membership);
const trialEndsAt=computed(()=>accountOverview.value?.trialEndsAt);
const upcoming=computed(()=>accountOverview.value?.upcoming);
const status=computed(()=>membership.value ? (membership.value.tier==='plusx5'?'PLUS ×5':'PLUS') : ct('PLUS 体验'));
const tabs = computed(() => [
  {key:'bag',label:ct('我的背包'),to:{name:'account'}},
  {key:'companions',label:ct('私人伴侣'),to:{name:'account',query:{tab:'companions'}}},
  {key:'album',label:ct('心动相册'),to:{name:'account',query:{tab:'album'}}},
  {key:'orders',label:ct('订单记录'),to:{name:'commerce-orders'}},
]);

function date(value:string) { return new Date(value).toLocaleDateString(clientLanguage.value); }

onMounted(refreshClientOverview);
watch(() => accountRealtime.value?.membership?.startAt, refreshClientOverview);

</script>

<template>
  <section v-if="clientAccount" class="account-page">
    <header class="account-header">
      <div class="account-person">
        <ClientAccountAvatar class="account-avatar" />
        <div>
          <h1>{{ displayName }}</h1>
          <p class="client-muted">{{ clientAccount.email }}</p>
          <ClientButton class="account-edit-profile" variant="text" size="small" aria-haspopup="dialog" @click="profileOpen=true">{{ t('editProfile') }}</ClientButton>
        </div>
      </div>
      <RouterLink :to="{name:'check-in'}" class="ui-button ui-button-small"><UiIcon name="gift" :size="16" /> {{ ct('每日签到') }}</RouterLink>
    </header>
      <ClientAssetsPanel :hide-gifts="activeTab!=='bag'" @recharge="showClientCommerce('recharge')">
        <template #after-wallet>
          <section class="account-membership" :aria-label="ct('会员')">
            <span class="account-member-icon"><UiIcon name="crown" :size="27" /></span>
            <div class="account-member-copy">
              <small>{{ membership || trialEndsAt ? status : 'AIP PLUS / PLUS ×5' }}</small>
              <h2>{{ ct('更细腻的回应，更从容的陪伴') }}</h2>
              <p v-if="membership">{{ ct('有效至') }} {{ date(membership.endAt) }}</p>
              <p v-else-if="trialEndsAt">{{ ct('体验有效至') }} {{ date(trialEndsAt) }} · {{ ct('模型自动容灾 · 优先排队') }}</p>
              <p v-else>{{ ct('模型自动容灾 · 优先排队 · 每日聊天额度') }}</p>
              <p v-for="term in upcoming" :key="term.startAt">{{ term.tier==='plusx5'?'PLUS ×5':'PLUS' }} · {{ date(term.startAt) }} {{ ct('生效') }}</p>
            </div>
            <ClientButton variant="gold" class="member-cta" aria-haspopup="dialog" @click="showClientCommerce('membership')">{{ membership?ct('会员与续费'):ct('对比会员权益') }} <UiIcon name="arrow" :size="16" /></ClientButton>
          </section>
          <nav id="client-account-tabs" class="account-tabs" :aria-label="ct('个人中心')">
            <RouterLink v-for="tab in tabs" :key="tab.key" v-slot="{ href,navigate }" :to="tab.to" custom>
              <a :href="href" class="ui-button ui-button-small" :class="{active:activeTab===tab.key}"
                :aria-current="activeTab===tab.key?'page':undefined" @click="navigate">{{ tab.label }}</a>
            </RouterLink>
          </nav>
          <CommerceOrdersView v-if="activeTab==='orders'" />
          <AccountAlbumView v-else-if="activeTab==='album'" />
          <AccountCompanionsView v-else-if="activeTab==='companions'" />
        </template>
      </ClientAssetsPanel>
    <div class="account-exit">
      <ClientButton @click="logoutOpen=true"><UiIcon name="logout" :size="17" /> {{ ct('退出登录') }}</ClientButton>
    </div>
    <ClientLogoutDialog v-model="logoutOpen" />
    <ClientProfileEditDialog v-model="profileOpen" :key="clientAccount.id" />
  </section>
</template>

<style scoped>
.account-page { display:grid; gap:22px; min-width:0; }
.account-header,.account-person { display:flex; align-items:center; gap:13px; }
.account-header { justify-content:space-between; }
.account-person { min-width:0; }
.account-avatar { flex:none; display:grid; place-items:center; width:58px; height:58px; border:1px solid #af93c377; border-radius:50%; background:#59476d; color:var(--text); font-size:24px; }
.account-person h1 { margin:0; font-size:clamp(22px,3vw,30px); overflow-wrap:anywhere; }
.account-person p { margin:4px 0 0; font-size:13px; overflow-wrap:anywhere; }
.account-person .account-edit-profile { padding-inline:0; color:var(--purple); }
.account-header > a { flex:none; }
.account-membership { display:flex; align-items:center; gap:14px; flex-wrap:wrap; padding:18px; border:1px solid #a681563d; border-radius:12px; background:linear-gradient(115deg,#352633,#251f30); }
.account-member-icon { display:grid; place-items:center; width:48px; height:48px; border-radius:12px; background:#e4b77c13; color:var(--gold); }
.account-member-copy { flex:1; min-width:175px; }
.account-member-copy small { color:var(--gold); letter-spacing:.06em; font-size:11px; }
.account-member-copy h2 { margin:4px 0; font-size:clamp(15px,2vw,19px); }
.account-member-copy p { margin:2px 0; color:var(--muted); font-size:12px; }
.account-tabs { display:flex; gap:8px; flex-wrap:wrap; padding-bottom:12px; border-bottom:1px solid var(--ui-control-border); }
.account-tabs a:not(.active) { background:transparent; border-color:transparent; color:var(--muted); }
.account-tabs a.active { color:var(--purple); }
.account-exit { display:flex; justify-content:center; border-top:1px solid var(--ui-control-border); padding-top:16px; }
.account-exit button { min-width:min(225px,100%); }
@media (max-width:520px) {
  .account-page { gap:16px; }
  .account-avatar { width:44px; height:44px; font-size:18px; }
  .account-membership { gap:8px; padding:12px; }
  .account-member-icon { width:36px; height:36px; }
  .member-cta { width:100%; }
}
</style>
