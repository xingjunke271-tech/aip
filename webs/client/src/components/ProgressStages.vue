<script setup lang="ts">
import { clientText as ct } from '../locales/client';

import { computed } from "vue";
import {
  formatProgress,
  getProgressStage,
  progressStages,
} from "../utils/characterProgress";
import UiIcon from "./UiIcon.vue";

const props = defineProps<{ current: number; highest: number; canInteract?: boolean }>();
const unlocked = computed(() => Math.max(props.current, props.highest));
const activeStage = computed(() => getProgressStage(unlocked.value));
const completed = computed(() => props.current >= 100);
</script>
<template>
  <div class="affinity-content">
    <div class="affinity-summary" :style="{ '--affinity-stage-color': activeStage.color, '--affinity-stage-tint': activeStage.color + '19' }">
      <div>
        <span class="affinity-caption">{{ ct('当前好感度') }}</span>
        <strong>{{ formatProgress(current) }}<small>%</small></strong>
      </div>
      <small v-if="highest > current" class="affinity-caption">{{ ct('历史最高') }} {{ formatProgress(highest) }}%</small>
    </div>

    <ol class="affinity-stages" :aria-label="ct('好感度阶段')">
      <li v-for="stage in progressStages" :key="stage.id" :aria-current="activeStage.id === stage.id ? 'step' : undefined"
        :style="{ '--affinity-stage-color': stage.color, '--affinity-stage-tint': stage.color + '19' }">
        <div class="affinity-stage-copy">
          <h3>{{ ct(stage.title) }} <small>{{ stage.min }}%–{{ stage.max === 100 ? 99.9 : stage.max + 0.9 }}%</small></h3>
          <p>{{ ct(stage.description) }} {{ ct('· 聊天加分 ×') }}{{ stage.chatScoreMultiplier }}</p>
        </div>
        <span class="affinity-stage-state" :class="{ unlocked: unlocked >= stage.min }">
          <UiIcon :name="unlocked >= stage.min ? 'check' : 'lock'" :size="14" />
          {{ activeStage.id === stage.id ? ct('当前阶段') : unlocked >= stage.min ? ct('已解锁') : ct('未解锁') }}
        </span>
      </li>
    </ol>

    <slot name="milestone">
      <div class="affinity-milestone">
        <UiIcon :name="completed ? 'crown' : 'lock'" :size="18" />
        <div>
          <strong>100% · {{ completed ? ct('已成为私人伴侣') : ct('成为私人伴侣') }}</strong>
          <p>{{ ct('持有人可更换人物外观或出售角色。') }}</p>
        </div>
      </div>
    </slot>
    <p v-if="canInteract === false" class="affinity-caption">{{ ct('该角色当前暂不可互动。') }}</p>
    <section class="affinity-rules">
      <h3>{{ ct('好感规则') }}</h3>
      <p>{{ ct('聊天按当前阶段倍率加分。每天最多向同一角色送礼 2 次。') }}</p>
      <p>{{ ct('已解锁的功能会保留。') }}</p>
    </section>
  </div>
</template>

<style scoped>
.affinity-content { display:grid; gap:12px; }
.affinity-summary { display:flex; align-items:flex-end; justify-content:space-between; gap:8px; padding:10px 12px; border-radius:10px; background:var(--affinity-stage-tint); }
.affinity-caption { display:block; margin:0; color:var(--muted); font-size:12px; }
.affinity-summary strong { display:block; color:var(--affinity-stage-color); font-size:30px; line-height:1.15; font-variant-numeric:tabular-nums; }
.affinity-summary strong small { margin-left:2px; font-size:15px; }
.affinity-stages { list-style:none; margin:0; padding:0; }
.affinity-stages li { display:flex; justify-content:space-between; align-items:center; gap:6px; padding:8px; }
.affinity-stages li + li { border-top:1px solid var(--border); }
.affinity-stages li[aria-current="step"] { border-radius:8px; background:var(--affinity-stage-tint); }
.affinity-stage-copy { min-width:0; }
.affinity-stage-copy h3,.affinity-rules h3 { margin:0; color:var(--text); font-size:13px; }
.affinity-stage-copy h3 { color:var(--affinity-stage-color); }
.affinity-stage-copy h3 small { margin-inline-start:4px; font-size:11px; font-weight:400; color:var(--muted); white-space:nowrap; }
.affinity-stage-copy p,.affinity-milestone p,.affinity-rules p { margin:2px 0 0; color:var(--muted); font-size:12px; line-height:1.45; }
.affinity-stage-state { display:inline-flex; flex:none; align-items:center; gap:3px; color:var(--muted); font-size:11px; }
.affinity-stage-state.unlocked { color:var(--affinity-stage-color); }
.affinity-milestone { display:flex; gap:8px; align-items:flex-start; padding:9px 10px; color:var(--gold); border:1px solid #8a6d5066; border-radius:8px; font-size:13px; }
.affinity-milestone svg { flex:none; }
.affinity-rules { padding:0 2px; }
</style>
