<script setup lang="ts">
import { clientText as ct } from '../locales/client';
import ClientDialog from './ClientDialog.vue';
import UiIcon from './UiIcon.vue';

const open = defineModel<boolean>({ required: true });

const periods = [
  { label: '日榜', description: '每天零点起' },
  { label: '周榜', description: '每周一零点起' },
  { label: '月榜', description: '每月 1 日零点起' },
  { label: '总榜', description: '累计历史成绩' },
];
</script>

<template>
  <ClientDialog v-model="open" :title="ct('榜单规则')" class="ranking-rules-dialog">
    <div class="ranking-rules">
      <section class="ranking-rule">
        <h3><UiIcon name="heart" :size="18" />{{ ct('角色人气榜') }}</h3>
        <p>{{ ct('给角色发送文字或语音并收到回复，即计为一次有效互动。每个周期内，同一账号对同一角色只计一次。') }}</p>
        <p>{{ ct('按有效互动人数排名，仅公开角色上榜。') }}</p>
      </section>
      <section class="ranking-rule">
        <h3><UiIcon name="trophy" :size="18" />{{ ct('用户攻略榜') }}</h3>
        <p>{{ ct('按周期内亲自将好感度首次提升至 100% 的角色数排名。同分并列。') }}</p>
        <p>{{ ct('完成攻略后自动上榜，展示昵称、头像和攻略数。') }}</p>
        <p>{{ ct('购买不计分，出售后保留成绩。') }}</p>
      </section>
      <section class="ranking-rule">
        <h3><UiIcon name="clock" :size="18" />{{ ct('统计周期（北京时间）') }}</h3>
        <dl class="ranking-rule-periods">
          <div v-for="period in periods" :key="period.label">
            <dt>{{ ct(period.label) }}</dt>
            <dd>{{ ct(period.description) }}</dd>
          </div>
        </dl>
      </section>
    </div>
  </ClientDialog>
</template>

<style scoped>
.ranking-rules-dialog {
  --ui-dialog-content-padding: 0 20px 18px;
}
.ranking-rules {
  display: grid;
  gap: 10px;
}
.ranking-rule {
  display: grid;
  gap: 6px;
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg);
}
.ranking-rule h3 {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 2px;
  font-size: 14px;
  color: var(--text);
}
.ranking-rule h3 svg {
  flex: none;
  color: var(--purple);
}
.ranking-rule p,
.ranking-rule-periods {
  margin: 0;
  font-size: 13px;
  line-height: 1.65;
  color: var(--muted);
}
.ranking-rule-periods {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.ranking-rule-periods > div {
  padding-block: 5px;
  padding-inline-end: 8px;
}
.ranking-rule-periods dt {
  color: var(--text);
  font-weight: 600;
}
.ranking-rule-periods dd {
  margin: 0;
}
</style>
