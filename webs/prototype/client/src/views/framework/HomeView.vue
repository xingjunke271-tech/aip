<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { Character } from '@aip/contracts';
import { api } from '../../api';

const characters = ref<Character[]>([]);
const loading = ref(true);
const error = ref('');

async function load() {
  loading.value = true;
  error.value = '';
  try { characters.value = (await api.characters()).items; }
  catch { error.value = '暂时无法加载角色，请检查后端服务后重试。'; }
  finally { loading.value = false; }
}
onMounted(load);
</script>

<template>
  <section class="hero">
    <p class="eyebrow">A LITTLE CLOSER, EVERY DAY</p>
    <h1>慢慢认识，<br /><em>认真陪伴。</em></h1>
    <p class="intro">从一句问候开始，让日常的小事有个分享的地方。</p>
  </section>
  <section aria-labelledby="characters-title">
    <div class="section-heading"><h2 id="characters-title">初次相遇</h2></div>
    <p v-if="loading" role="status">正在准备这次相遇…</p>
    <div v-else-if="error" class="notice" role="alert">{{ error }} <button @click="load">重新加载</button></div>
    <div v-else class="cards">
      <article v-for="character in characters" :key="character.id" class="character-card">
        <div class="portrait" aria-hidden="true">林<span>一段故事，从这里开始</span></div>
        <div class="character-content">
          <h3>{{ character.name }}</h3>
          <p>{{ character.description }}</p>
          <blockquote>“{{ character.greeting }}”</blockquote>
          <p class="muted">聊天功能正在准备中</p>
        </div>
      </article>
    </div>
  </section>
</template>
