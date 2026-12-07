<script setup lang="ts">
import { clientText as ct } from '../locales/client';
</script>
<template>
  <section class="client-auth not-found" aria-labelledby="not-found-title">
    <p class="status-code">404</p>
    <h1 id="not-found-title">{{ ct('页面未找到') }}</h1>
    <p class="client-muted">{{ ct('链接可能已失效，或地址有误。') }}</p>
    <RouterLink :to="{ name: 'discover' }" class="client-primary">{{ ct('返回首页') }}</RouterLink>
  </section>
</template>

<style scoped>
.not-found {
  text-align: center;
}

.status-code {
  margin: 0 0 12px;
  color: var(--purple);
  font-size: clamp(52px, 12vw, 88px);
  font-weight: 700;
  line-height: 1;
}

.client-primary {
  margin-top: 8px;
}
</style>
