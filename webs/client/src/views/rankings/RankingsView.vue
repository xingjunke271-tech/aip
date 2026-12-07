<script setup lang="ts">
import { computed,ref,watch } from 'vue';
import type { ClientRankingBoard,ClientRankingPeriod,ClientRankings,PublicCharacter } from '@aip/contracts';
import { clientAccount,readClientRankings } from '../../api/client-api';
import { showClientAuth } from '../../state/client-auth-dialog';
import { clientLanguage } from '../../locales/client-language';
import { clientText as ct } from '../../locales/client';
import ClientButton from '../../components/ClientButton.vue';
import ClientSegmentedControl from '../../components/ClientSegmentedControl.vue';
import RankingRulesDialog from '../../components/RankingRulesDialog.vue';
import UiIcon from '../../components/UiIcon.vue';
import CharacterProfileDialog from '../discovery/CharacterProfileDialog.vue';

const board=ref<ClientRankingBoard>('characters');
const period=ref<ClientRankingPeriod>('all');
const boards=[{id:'characters',label:'角色人气榜',icon:'heart'},{id:'users',label:'用户攻略榜',icon:'trophy'}] as const;
const periods=[{id:'day',label:'日榜'},{id:'week',label:'周榜'},{id:'month',label:'月榜'},{id:'all',label:'总榜'}] as const;
const boardOptions=computed(()=>boards.map(({id,label,icon})=>({value:id,label:ct(label),icon})));
const periodOptions=computed(()=>periods.map(({id,label})=>({value:id,label:ct(label)})));
const rankings=ref<ClientRankings>();
const loading=ref(false);
const failed=ref('');
const showRules=ref(false);
const activeCharacter=ref<PublicCharacter|null>(null);
const profileOpen=ref(false);
let readVersion=0;

const mine=computed(()=>rankings.value?.board==='users'?rankings.value.mine:null);
const characters=computed(()=>rankings.value?.board==='characters'?rankings.value.data:[]);
const users=computed(()=>rankings.value?.board==='users'?rankings.value.data:[]);
const periodLabel=computed(()=>ct(periods.find(item=>item.id===period.value)!.label));
const boardTitle=computed(()=>ct(board.value==='characters'?'人气相遇':'攻略成就'));

// 只在页面交互时读取榜单，快速切换时忽略较早的响应。
async function load(reset=false) {
  const page=reset||!rankings.value?1:rankings.value.pagination.nextPage;
  if(page===null||loading.value&&!reset)return;
  const version=++readVersion;
  if(reset)rankings.value=undefined;
  loading.value=true;
  failed.value='';
  try {
    const response=await readClientRankings(board.value,period.value,page);
    if(version!==readVersion)return;
    const previous=rankings.value;
    if(!reset&&previous?.board==='characters'&&response.board==='characters')response.data=[...previous.data,...response.data];
    if(!reset&&previous?.board==='users'&&response.board==='users')response.data=[...previous.data,...response.data];
    rankings.value=response;
  }catch(error){
    if(version===readVersion)failed.value=error instanceof Error?error.message:ct('加载失败');
  }finally{if(version===readVersion)loading.value=false;}
}

// 复用发现页的角色资料弹窗。
function openCharacter(character:PublicCharacter){
  activeCharacter.value=character;
  profileOpen.value=true;
}

watch([board,period,clientLanguage,()=>clientAccount.value?.id],()=>{void load(true);},{immediate:true});
</script>

<template>
  <section class="rankings-page">
    <header class="ranking-header">
      <h1>{{ ct('心动排行榜') }}</h1>
      <ClientButton aria-haspopup="dialog" @click="showRules=true">
        <UiIcon name="book" :size="17"/>{{ ct('榜单规则') }}
      </ClientButton>
    </header>
    <RankingRulesDialog v-model="showRules" />
    <ClientSegmentedControl v-model="board" :options="boardOptions" :label="ct('选择榜单')" class="ranking-control" />
    <ClientSegmentedControl v-model="period" :options="periodOptions" :label="ct('选择榜单周期')"
      variant="plain" size="small" class="ranking-control" />

    <section class="ui-panel ranking-board" :aria-label="ct(board==='characters'?'角色人气榜':'用户攻略榜')">
      <header class="ranking-board-heading">
        <h2>{{ boardTitle }}</h2>
        <span class="ui-tag ui-tone-accent">{{ periodLabel }}</span>
      </header>
      <section v-if="board==='users'&&(mine||!clientAccount)" class="ranking-personal">
        <div class="ranking-personal-summary">
          <UiIcon name="trophy" :size="25" />
          <h3>{{ ct('我的攻略成绩') }}</h3>
          <div v-if="mine" class="ranking-personal-result">
            <strong>{{ mine.rank===null ? ct('暂未上榜') : ct('第 {0} 名',mine.rank) }}</strong>
            <small>{{ ct('攻略 {0} 位',mine.score.toLocaleString()) }}</small>
          </div>
          <ClientButton v-else size="small" variant="text" @click="showClientAuth('login')">{{ ct('登录查看成绩') }}</ClientButton>
        </div>
      </section>
      <ol v-if="characters.length||users.length" class="ranking-list">
        <li v-for="entry in characters" :key="entry.character.id" class="ranking-row ranking-character">
          <span class="ranking-place" :class="{ 'ranking-top':entry.rank<=3 }">{{ String(entry.rank).padStart(2,'0') }}</span>
          <span class="ui-avatar ranking-portrait" aria-hidden="true">
            <img v-if="entry.character.coverUrl" :src="entry.character.coverUrl" alt="" loading="lazy" />
            <template v-else>{{ entry.character.name.slice(0,1) }}</template>
          </span>
          <div class="ranking-profile">
            <h3>{{ entry.character.name }}</h3>
            <p v-if="entry.character.occupation">{{ entry.character.occupation }}</p>
            <p v-if="entry.character.signature" class="ranking-signature">{{ entry.character.signature }}</p>
          </div>
          <div class="ranking-score"><strong>{{ entry.score.toLocaleString() }}</strong><small>{{ ct('人互动') }}</small></div>
          <ClientButton size="small" class="ranking-action" :aria-label="ct('认识 {0}',entry.character.name)" @click="openCharacter(entry.character)">
            {{ ct('认识 TA') }}<UiIcon name="arrow" :size="15"/>
          </ClientButton>
        </li>
        <li v-for="entry in users" :key="entry.id" class="ranking-row" :class="{'ranking-me':entry.id===clientAccount?.id}">
          <span class="ranking-place" :class="{ 'ranking-top':entry.rank<=3 }">{{ String(entry.rank).padStart(2,'0') }}</span>
          <span class="ui-avatar ranking-user-avatar" aria-hidden="true">
            <img v-if="entry.avatarUrl" :src="entry.avatarUrl" alt="" loading="lazy" />
            <template v-else>{{ entry.name?.slice(0,1) || '·' }}</template>
          </span>
          <div class="ranking-profile">
            <h3>{{ entry.name || ct('匿名用户') }} <span v-if="entry.id===clientAccount?.id" class="ui-tag ui-tone-accent">{{ ct('我') }}</span></h3>
          </div>
          <div class="ranking-score"><strong>{{ entry.score.toLocaleString() }}</strong><small>{{ ct('位完全攻略') }}</small></div>
        </li>
      </ol>
      <p v-if="loading" class="ui-empty" role="status">{{ ct('正在加载…') }}</p>
      <div v-else-if="failed" class="ui-empty" role="alert">
        <p class="client-error">{{ failed }}</p><ClientButton variant="text" @click="load()">{{ ct('重试') }}</ClientButton>
      </div>
      <div v-else-if="!rankings?.data.length" class="ui-empty">
        <UiIcon :name="board==='characters'?'heart':'trophy'" :size="30"/>{{ ct('暂未有人上榜') }}
      </div>
      <ClientButton v-else-if="rankings?.pagination.nextPage" class="ranking-more" variant="text" @click="load()">{{ ct('加载更多') }}</ClientButton>
    </section>
    <CharacterProfileDialog v-model="profileOpen" :character="activeCharacter" :signed-in="!!clientAccount" />
  </section>
</template>

<style scoped>
.rankings-page { display:grid; gap:12px; }
.ranking-header,.ranking-board-heading { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.ranking-header { flex-wrap:wrap; margin-block-end:12px; }
.ranking-header h1,.ranking-board h2,.ranking-board h3,.ranking-board p { margin:0; }
.ranking-board { padding:0; overflow:hidden; }
.ranking-board-heading {
  padding:24px 26px; border-block-end:1px solid var(--border);
  background:radial-gradient(ellipse at top right,color-mix(in srgb,var(--gold) 16%,transparent),transparent 75%),var(--ui-panel-raised);
}
.ranking-board-heading h2 { font-size:22px; }
.ranking-list { list-style:none; padding:0 24px; margin:0; }
.ranking-row { display:grid; grid-template-columns:2rem 43px minmax(0,1fr) auto; align-items:center; gap:16px; padding-block:20px; }
.ranking-character { grid-template-columns:2rem 68px minmax(0,1fr) auto auto; }
.ranking-row + .ranking-row { border-block-start:1px solid var(--border); }
.ranking-portrait { width:68px; height:84px; border-radius:var(--ui-radius); }
.ranking-portrait img { object-position:top; }
.ranking-user-avatar { width:43px; height:43px; }
.ranking-profile { min-width:0; overflow-wrap:anywhere; }
.ranking-profile h3 { font-size:16px; }
.ranking-profile p { margin-block-start:4px; color:var(--muted); font-size:12px; }
.ranking-profile .ranking-signature { margin-block-start:8px; }
.ranking-place,.ranking-score { font-variant-numeric:tabular-nums; }
.ranking-place { color:var(--muted); font-size:21px; font-style:italic; }
.ranking-top,.ranking-personal-summary svg { color:var(--gold); }
.ranking-score,.ranking-personal-result { display:grid; gap:3px; text-align:end; }
.ranking-score strong { color:var(--purple); font-size:23px; line-height:1.2; }
.ranking-score small,.ranking-personal-result small { color:var(--muted); font-size:12px; }
.ranking-me h3 { color:var(--purple); }
.ranking-me .ui-tag { padding:1px 5px; font-size:11px; }
.ranking-personal { padding:18px 24px; background:var(--ui-panel-raised); border-block-end:1px solid var(--border); }
.ranking-personal-summary { display:flex; align-items:center; gap:12px; }
.ranking-personal-summary :is(.ranking-personal-result,.ui-button) { margin-inline-start:auto; }
.ranking-more { display:flex; margin:8px auto; }
@media (max-width:600px) {
  .ranking-control { width:100%; }
  .ranking-board-heading,.ranking-personal { padding:16px; }
  .ranking-board-heading h2 { font-size:19px; }
  .ranking-list { padding-inline:13px; }
  .ranking-row { grid-template-columns:1.5rem 43px minmax(0,1fr) auto; gap:8px; padding-block:14px; }
  .ranking-character { grid-template-columns:1.5rem 48px minmax(0,1fr) auto; }
  .ranking-portrait { width:48px; height:63px; }
  .ranking-action { grid-column:2/-1; }
  .ranking-place,.ranking-score strong { font-size:18px; }
  .ranking-profile .ranking-signature { display:none; }
}
</style>
