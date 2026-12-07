<script setup lang="ts">
import type { ImageGenerationEstimate } from '@aip/contracts';
import { useMediaProgress } from './useMediaProgress';
import { clientText as ct } from '../../locales/client';

const props = defineProps<{ status: 'pending'|'ready'; estimate?: ImageGenerationEstimate | null; active: boolean }>();
const { percent, showCompletion } = useMediaProgress(props);
</script>

<template>
  <div v-if="status === 'pending' || showCompletion" class="photo-progress" :class="{ complete: status === 'ready' }">
    <div class="progress-caption">
      <span v-if="status === 'pending'">{{ ct('照片生成中…') }}</span>
      <span class="progress-value">{{ percent }}%</span>
    </div>
    <div class="progress-track" role="progressbar" :aria-label="ct('照片生成中…')" :aria-valuenow="percent">
      <div class="progress-fill" :style="{ width: `${percent}%` }"></div>
    </div>
  </div>
</template>

<style scoped>
.photo-progress { display:grid; align-content:center; gap:7px; width:100%; padding:16px; }
.progress-caption { display:flex; align-items:center; gap:8px; color:var(--text); font-size:12px; }
.progress-value { margin-inline-start:auto; font-variant-numeric:tabular-nums; }
.progress-track { height:4px; overflow:hidden; border-radius:999px; background:var(--ui-control-border); }
.progress-fill { height:100%; border-radius:inherit; background:var(--purple); transition:width .25s linear; }
.complete { position:absolute; z-index:1; inset:auto 0 0; padding:10px 14px; pointer-events:none; background:rgb(16 11 24 / 85%); }
@media (prefers-reduced-motion: reduce) { .progress-fill { transition:none; } }
</style>
