<script setup lang="ts">
import { clientText as ct } from '../../locales/client';

import { computed, onMounted, ref, watch } from 'vue';
import type { CheckInReward } from '@aip/contracts';
import { submitClientCheckIn } from '../../api/client-api';
import { accountOverview, accountOverviewError as error, accountRealtime, refreshClientOverview as load, updateClientOverview } from '../../state/client-account-state';
import ClientButton from '../../components/ClientButton.vue';
import { showClientToast } from '../../state/client-toast';
import { showClientCommerce } from '../../state/client-commerce-dialog';
import UiIcon from '../../components/UiIcon.vue';

const tiers = [
  { id: 'free', name: '普通用户', gift: 'coffee', giftName: '暖心咖啡', daily: '当日聊天 6 条' },
  { id: 'plus', name: 'PLUS', gift: 'chocolate', giftName: '心动巧克力', daily: '心动券 2 张' },
  { id: 'plusx5', name: 'PLUS ×5', gift: 'musicbox', giftName: '时光音乐盒', daily: '心动券 10 张' },
] as const;
const checkIn = computed(() => accountOverview.value?.checkIn);
const membership = computed(() => accountOverview.value?.membership);
const tier = computed(() => tiers.find(item => item.id === membership.value?.tier) ?? tiers[0]);
const completed = computed(() => checkIn.value ? checkIn.value.position - Number(!checkIn.value.claimed) : 0);
const busy = ref(false);
onMounted(load);
watch([() => accountRealtime.value?.localDay, () => accountRealtime.value?.membership?.startAt], load);

// 优先展示后台道具名称，停用或历史道具使用签到礼物的默认名称。
function giftName(id: string) {
  return ct(accountOverview.value?.assets.gifts.find(gift => gift.id === id)?.name
    ?? tiers.find(item => item.gift === id)?.giftName
    ?? id);
}

// 把当前领取或补领结果统一显示为奖励标签。
function describeReward(reward: Partial<CheckInReward>) {
  const gifts = reward.gifts ?? (reward.gift ? [reward.gift] : []);
  return [
    ...(reward.chats ? [ct('当日聊天 {0} 条',reward.chats)] : []),
    ...(reward.tickets ? [ct('心动券 {0} 张',reward.tickets)] : []),
    ...gifts.map(gift => `${giftName(gift)} ×1`),
  ];
}

const todayRewards = computed(() => describeReward(checkIn.value?.reward ?? {}));
const supplementRewards = computed(() => describeReward(checkIn.value?.supplement ?? {}));
const days = computed(() => Array.from({ length: 7 }, (_, index) => {
  const day = index + 1;
  const current = day === checkIn.value?.position;
  const claimed = day <= completed.value;
  const preview = describeReward({
    chats: membership.value ? 0 : day === 3 ? 12 : 6,
    tickets: (membership.value?.checkInTickets ?? 0) * (day === 3 ? 2 : 1),
    gift: day === 7 ? tier.value.gift : null,
  });
  return { day, current, claimed, rewards: current ? todayRewards.value : preview };
}));

// 手动签到或补领今日会员奖励。
async function claim() {
  if (busy.value || !checkIn.value || (checkIn.value.claimed && !checkIn.value.supplement)) return;
  const supplement = Boolean(checkIn.value.supplement);
  busy.value = true;
  try {
    await updateClientOverview(submitClientCheckIn);
    showClientToast(supplement ? ct('会员奖励已补领') : ct('签到成功'), 'success');
  } catch (failure) {
    showClientToast(failure instanceof Error ? failure.message : ct('领取失败，请重试'), 'error');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="check-in">
    <header class="check-in-header">
      <div><h1>{{ ct('每日签到') }}</h1><p class="client-muted">{{ ct('连续签到 7 天，开启一个新的周期。') }}</p></div>
      <RouterLink :to="{name:'account'}" class="ui-button ui-button-text">{{ ct('我的背包') }} <UiIcon name="arrow" :size="15" /></RouterLink>
    </header>
    <p v-if="error" class="client-error" role="alert">{{ error }} <ClientButton variant="text" @click="load">{{ ct('重试') }}</ClientButton></p>
    <template v-else-if="checkIn">
      <section class="check-in-summary" :aria-label="ct('今日签到')">
        <div class="check-in-orbit"><UiIcon name="gift" :size="32" /></div>
        <div class="check-in-today">
          <span class="ui-tag">{{ ct(tier.name) }} · {{ ct('本轮第 {0} 天',checkIn.position) }}</span>
          <h2>{{ checkIn.supplement ? ct('今日有会员奖励可补领') : checkIn.claimed ? ct('今日已签到') : ct('领取今日奖励') }}</h2>
          <div class="check-in-rewards">
            <span v-for="reward in todayRewards" :key="reward">{{ reward }}</span>
            <span v-if="!todayRewards.length">{{ ct('累计签到进度') }}</span>
          </div>
          <div v-if="supplementRewards.length" class="check-in-rewards check-in-supplement">
            <span v-for="reward in supplementRewards" :key="reward">{{ ct('补领 ·') }} {{ reward }}</span>
          </div>
        </div>
        <ClientButton variant="primary" :loading="busy" :disabled="checkIn.claimed && !checkIn.supplement" @click="claim">
          <UiIcon :name="checkIn.claimed && !checkIn.supplement ? 'check' : 'gift'" :size="17" />
          {{ checkIn.supplement ? ct('补领奖励') : checkIn.claimed ? ct('已领取') : ct('立即签到') }}
        </ClientButton>
      </section>

      <section aria-labelledby="check-in-cycle">
        <div class="check-in-section-heading"><h2 id="check-in-cycle">{{ ct('七日签到') }}</h2><span class="client-muted">{{ ct('本轮已签到') }} {{ completed }} {{ ct('/ 7 天') }}</span></div>
        <ol class="check-in-days">
          <li v-for="item in days" :key="item.day" :aria-current="item.current ? 'step' : undefined"
            :class="{claimed:item.claimed,current:item.current,bonus:item.day===3 || item.day===7}">
            <span class="check-in-day-title"><strong>{{ ct('第') }} {{ item.day }} {{ ct('天') }}</strong><UiIcon v-if="item.claimed" name="check" :size="14" /></span>
            <UiIcon class="check-in-day-icon" :name="item.day===7 ? 'gift' : item.day===3 ? 'spark' : 'heart'" :size="25" />
            <span v-if="item.day===3 || item.day===7" class="check-in-bonus">{{ item.day===3 ? ct('双倍基础奖励') : ct('额外礼物') }}</span>
            <div class="check-in-day-rewards">
              <span v-for="reward in item.rewards" :key="reward">{{ reward }}</span>
              <span v-if="!item.rewards.length">{{ ct('累计签到进度') }}</span>
            </div>
            <small class="check-in-day-state">{{ item.claimed ? ct('已签到') : item.current ? ct('今日可领') : ct('待签到') }}</small>
          </li>
        </ol>
      </section>

      <section class="ui-panel check-in-compare" aria-labelledby="check-in-compare">
        <div class="check-in-section-heading">
          <h2 id="check-in-compare">{{ ct('不同身份的签到奖励') }}</h2>
          <ClientButton variant="text" size="small" aria-haspopup="dialog" @click="showClientCommerce('membership')">
            {{ ct('会员权益') }} <UiIcon name="arrow" :size="15" />
          </ClientButton>
        </div>
        <table class="check-in-reward-table">
          <thead><tr><th scope="col">{{ ct('奖励') }}</th><th v-for="item in tiers" :key="item.id" scope="col">{{ ct(item.name) }}</th></tr></thead>
          <tbody>
            <tr><th scope="row">{{ ct('每日') }}</th><td v-for="item in tiers" :key="item.id">{{ ct(item.daily) }}</td></tr>
            <tr><th scope="row">{{ ct('第 3 天额外') }}</th><td v-for="item in tiers" :key="item.id">{{ ct(item.daily) }}</td></tr>
            <tr><th scope="row">{{ ct('第 7 天额外') }}</th><td v-for="item in tiers" :key="item.id">{{ giftName(item.gift) }} ×1</td></tr>
          </tbody>
        </table>
        <p class="client-muted check-in-rules">{{ ct('奖励按当前身份预览，已领取的奖励以发放记录为准。签到按账号时区在每日 00:00 刷新，漏签后从第 1 天重新累计。签到获得的聊天额度当天有效，心动券长期有效。') }}</p>
      </section>
    </template>
    <p v-else class="client-muted" role="status">{{ ct('正在加载签到…') }}</p>
  </section>
</template>

<style scoped>
.check-in { display:grid; gap:20px; }
.check-in-header,.check-in-summary,.check-in-section-heading { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.check-in-header h1,.check-in-summary h2,.check-in-section-heading h2 { margin:0; }
.check-in-header h1 { font-size:clamp(22px,3vw,28px); }
.check-in-header p { margin:4px 0 0; }
.check-in-header a,.check-in-summary button,.check-in-section-heading a { flex:none; }
.check-in-summary,.check-in-days li { border:1px solid var(--ui-control-border); border-radius:12px; background:var(--ui-panel-raised); }
.check-in-summary { gap:16px; padding:18px; background:linear-gradient(110deg,#362947,var(--ui-panel-raised) 68%); }
.check-in-orbit { display:grid; place-items:center; flex:none; width:64px; height:64px; border-radius:50%; background:color-mix(in srgb, var(--purple) 13.3%, transparent); color:var(--purple); }
.check-in-today { flex:1; min-width:0; }
.check-in-summary h2 { margin:6px 0; font-size:19px; }
.check-in-summary .ui-tag { font-size:11px; }
.check-in-rewards { display:flex; flex-wrap:wrap; gap:5px 8px; }
.check-in-rewards span { padding:2px 7px; border-radius:5px; background:color-mix(in srgb, var(--purple) 10.2%, transparent); color:var(--text); font-size:12px; }
.check-in-supplement { margin-top:6px; }
.check-in-supplement span { color:var(--gold); }
.check-in-section-heading { margin-bottom:10px; }
.check-in-section-heading h2 { font-size:17px; }
.check-in-section-heading > span { font-size:12px; }
.check-in-days { list-style:none; display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); gap:8px; padding:0; margin:0; }
.check-in-days li { display:flex; flex-direction:column; align-items:center; gap:5px; padding:11px 5px; background:var(--surface); text-align:center; font-size:13px; }
.check-in-days li.current { border-color:var(--purple); background:#30253d; }
.check-in-day-title { display:flex; align-items:center; justify-content:center; gap:5px; width:100%; }
.check-in-day-title svg { color:var(--ui-success); }
.check-in-day-icon { margin:4px 0; color:var(--purple); }
.check-in-days .bonus .check-in-day-icon,.check-in-bonus { color:var(--gold); }
.check-in-bonus,.check-in-day-state { font-size:11px; }
.check-in-day-rewards { display:grid; gap:2px; overflow-wrap:anywhere; }
.check-in-day-state { margin-top:auto; padding-top:5px; color:var(--muted); }
.check-in-compare { padding:14px; }
.check-in-reward-table { width:100%; table-layout:fixed; border-collapse:collapse; text-align:start; font-size:13px; }
.check-in-reward-table th,.check-in-reward-table td { padding:9px 6px; border-bottom:1px solid var(--border); text-align:start; overflow-wrap:anywhere; }
.check-in-reward-table th { font-weight:500; color:var(--muted); }
.check-in-rules { margin:12px 0 0; font-size:12px; }
@media (max-width:820px) { .check-in-days { grid-template-columns:repeat(4,minmax(0,1fr)); } }
@media (max-width:480px) {
  .check-in { gap:16px; }
  .check-in-header { align-items:flex-start; }
  .check-in-header a { padding-inline:0; }
  .check-in-summary { display:grid; grid-template-columns:auto minmax(0,1fr); gap:10px; padding:12px; }
  .check-in-orbit { width:46px; height:46px; }
  .check-in-summary button { grid-column:1 / -1; }
  .check-in-days { gap:6px; }
  .check-in-days li { font-size:12px; }
  .check-in-reward-table { font-size:12px; }
}
</style>
