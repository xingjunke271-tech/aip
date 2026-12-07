<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { api } from '../../api';

const loading = ref(false);
const apiStatus = ref('尚未检查');
const pgStatus = ref('尚未检查');
const redisStatus = ref('尚未检查');

async function refresh() {
  loading.value = true;
  const results = await Promise.allSettled([api.health(), api.ready()]);
  apiStatus.value = results[0].status === 'fulfilled' ? '运行正常' : '无法连接';
  if (results[1].status === 'fulfilled') {
    pgStatus.value = results[1].value.checks.postgres ? '连接正常' : '未就绪';
    redisStatus.value = results[1].value.checks.redis ? '连接正常' : '未就绪';
  } else {
    pgStatus.value = redisStatus.value = '无法检查';
  }
  loading.value = false;
}
onMounted(refresh);
</script>

<template>
  <section class="status-section">
    <p class="eyebrow">DEVELOPMENT</p>
    <h1>基础服务状态</h1>
    <p class="intro">检查 Web、API、PostgreSQL 与 Redis 的基础连接。</p>
    <dl class="status-list" aria-live="polite" :aria-busy="loading">
      <div><dt>API</dt><dd>{{ apiStatus }}</dd></div>
      <div><dt>PostgreSQL</dt><dd>{{ pgStatus }}</dd></div>
      <div><dt>Redis</dt><dd>{{ redisStatus }}</dd></div>
    </dl>
    <button :disabled="loading" @click="refresh">{{ loading ? '检查中…' : '重新检查' }}</button>
  </section>
</template>
