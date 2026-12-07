<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { MediaGenerationEstimate } from '@aip/contracts';
import { useMediaProgress } from './useMediaProgress';
import UiIcon from '../../components/UiIcon.vue';
import { showClientToast } from '../../state/client-toast';
import { clientText as ct } from '../../locales/client';

const props = defineProps<{ source?: string; estimate?: MediaGenerationEstimate | null; active?: boolean; durationMs?: number; transcript?: string; status?: 'locked' | 'pending' | 'ready' | 'failed'; playing: boolean }>();
const emit = defineEmits<{ play: []; stop: []; unlock: [] }>();
const { percent, showCompletion } = useMediaProgress(props);
const audio = ref<HTMLAudioElement>();
const expanded = ref(false);
const seconds = computed(() => typeof props.durationMs === 'number' && props.durationMs > 0 ? Math.ceil(props.durationMs / 1000) : undefined);
const playable = computed(() => (!props.status || props.status === 'ready') && !!props.source);
const canRead = computed(() => (!props.status || props.status === 'ready') && !!props.transcript?.trim());
const stateLabel = computed(() => props.status === 'locked' ? ct('语音待解锁') : props.status === 'pending' ? ct('语音生成中…')
  : props.status === 'failed' ? ct('语音生成失败') : ct('语音消息'));

// 播放或暂停当前声音，加载失败时保留可用的文字内容。
async function togglePlayback() {
  const player = audio.value;
  if (!player) return;
  if (!player.paused) { player.pause(); return; }
  try { await player.play(); }
  catch (error) { if (!(error instanceof DOMException && error.name === 'AbortError')) showClientToast(ct('语音播放失败'), 'error'); }
}

watch(() => props.playing, playing => { if (!playing) audio.value?.pause(); });
</script>

<template>
  <div class="voice-bubble">
    <div class="voice-controls">
      <span v-if="status === 'pending' || showCompletion" class="voice-progress" role="progressbar"
        :aria-label="ct('语音生成中…')" :aria-valuenow="percent" :title="ct('语音生成中…')">
        <UiIcon name="voice-wave" :size="18" aria-hidden="true" />
        <span class="voice-track"><span :style="{ width: percent + '%' }" /></span>
        <span class="voice-percent">{{ percent }}%</span>
      </span>
      <button v-else-if="playable" type="button" class="voice-action" :aria-label="playing ? ct('暂停语音') : ct('播放语音消息')" @click="togglePlayback">
        <UiIcon :name="playing ? 'pause' : 'play'" :size="17" /><UiIcon name="voice-wave" :size="22" />
        <span v-if="seconds">{{ seconds }}″</span><span v-else>{{ ct('语音消息') }}</span>
      </button>
      <button v-else-if="status === 'locked' || status === 'failed'" type="button" class="voice-action" aria-haspopup="dialog" @click="emit('unlock')">
        <UiIcon :name="status === 'locked' ? 'lock' : 'voice-wave'" :size="16" />{{ status === 'failed' ? ct('重新生成') : stateLabel }}
      </button>
      <span v-else class="voice-state"><UiIcon name="voice-wave" :size="20" />{{ stateLabel }}</span>
      <div v-if="$slots.delivery" class="voice-delivery"><slot name="delivery" /></div>
      <button v-if="canRead && !showCompletion" type="button" class="voice-text" :aria-expanded="expanded" @click="expanded=!expanded">
        {{ expanded ? ct('收起') : ct('转文字') }}
      </button>
    </div>
    <audio v-if="playable" ref="audio" :src="source" preload="none" @play="emit('play')" @pause="emit('stop')" @ended="emit('stop')" />
    <p v-if="canRead && expanded" class="voice-transcript">{{ transcript }}</p>
  </div>
</template>

<style scoped>
.voice-bubble { display:grid; gap:4px; min-width:0; }
.voice-controls { display:flex; flex-wrap:wrap; align-items:center; gap:4px 8px; }
.voice-progress { display:inline-flex; align-items:center; gap:6px; min-height:30px; max-width:100%; color:var(--purple); }
.voice-track { width:clamp(36px,10vw,54px); height:4px; overflow:hidden; border-radius:999px; background:var(--ui-control-border); }
.voice-track > span { display:block; height:100%; border-radius:inherit; background:currentColor; transition:width .25s linear; }
.voice-percent { min-width:4ch; text-align:end; font-size:12px; font-variant-numeric:tabular-nums; }
@media (prefers-reduced-motion: reduce) { .voice-track > span { transition:none; } }
.voice-action, .voice-state { display:inline-flex; align-items:center; gap:7px; min-height:30px; color:inherit; white-space:nowrap; }
.voice-action, .voice-text { border:0; padding:0; background:none; cursor:pointer; }
.voice-action svg, .voice-state svg, .voice-text { color:var(--purple); }
.voice-text, .voice-delivery { font-size:12px; }
.voice-delivery { display:flex; align-items:center; color:var(--muted); }
.voice-delivery small { font-size:inherit; }
.voice-transcript { margin:2px 0 0; padding-top:5px; border-top:1px solid var(--ui-control-border); white-space:pre-wrap; overflow-wrap:anywhere; }
</style>
