<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import UiIcon from '../../components/UiIcon.vue';
import { showClientToast } from '../../state/client-toast';
import { clientText as ct } from '../../locales/client';
import { clientLanguage } from '../../locales/client-language';
import { startChatDictation } from './chat-dictation';

const props = defineProps<{ disabled: boolean }>();
const emit = defineEmits<{ recorded: [blob: Blob, durationMs: number, transcript: string] }>();
const phase = ref<'idle' | 'requesting' | 'recording'>('idle');
const elapsed = ref(0);
const swiped = ref(false);
const liveText = ref('');
const transcriptPreview = ref<HTMLElement>();
type VoiceSession = { recorder: MediaRecorder; durationMs: number; transcript: Promise<string>; dictation?: ReturnType<typeof startChatDictation> };
let pointer: { id: number; y: number } | undefined;
let sequence = 0;
let session: VoiceSession | undefined;
let mounted = true;
let started = 0;
let timer: ReturnType<typeof setInterval> | undefined;
let limit: ReturnType<typeof setTimeout> | undefined;
const hint = computed(() => phase.value === 'requesting' ? ct('正在打开麦克风…') : phase.value === 'recording'
  ? swiped.value ? ct('松开取消') : ct(liveText.value ? '松开发送' : '松开结束') : ct('按住说话'));

// 停止录音与听写，只交付达到一秒且未取消的录音和识别文字。
function finish(keep: boolean) {
  if (phase.value === 'idle') return;
  const duration = Math.min(60_000, Math.round(performance.now() - started));
  const recording = phase.value === 'recording';
  const acceptedDuration = keep && recording && !swiped.value && duration >= 1000 ? duration : 0;
  pointer = undefined;
  phase.value = 'idle';
  if (!recording) sequence++;
  clearInterval(timer);
  clearTimeout(limit);
  const current = session;
  session = undefined;
  if (current) {
    current.durationMs = acceptedDuration;
    current.transcript = current.dictation?.finish(acceptedDuration > 0) ?? Promise.resolve('');
    if (current.recorder.state !== 'inactive') current.recorder.stop();
    current.recorder.stream.getTracks().forEach(track => track.stop());
  }
  if (keep && recording && !swiped.value && !acceptedDuration) showClientToast(ct('录音不足 1 秒'), 'error');
}

// 用户按住后才申请麦克风权限，迟到的授权立即释放。
async function start() {
  if (props.disabled || phase.value !== 'idle') return;
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    showClientToast(ct('当前浏览器无法录音'), 'error');
    return;
  }
  const request = ++sequence;
  elapsed.value = 0;
  swiped.value = false;
  liveText.value = '';
  phase.value = 'requesting';
  let stream: MediaStream | undefined;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (request !== sequence) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    const recorder = new MediaRecorder(stream);
    const current: VoiceSession = { recorder, durationMs: 0, transcript: Promise.resolve('') };
    const chunks: Blob[] = [];
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = async () => {
      if (!mounted) return;
      if (session === current) {
        finish(false);
        showClientToast(ct('录音失败，请重试'), 'error');
      } else if (current.durationMs && chunks.length) {
        const transcript = await current.transcript;
        if (mounted) emit('recorded', new Blob(chunks, { type: recorder.mimeType }), current.durationMs, transcript);
      } else if (current.durationMs) showClientToast(ct('录音失败，请重试'), 'error');
    };
    recorder.onerror = () => {
      if (session !== current) return;
      finish(false);
      showClientToast(ct('录音失败，请重试'), 'error');
    };
    recorder.start();
    session = current;
    started = performance.now();
    phase.value = 'recording';
    current.dictation = startChatDictation(stream.getAudioTracks()[0], clientLanguage.value, text => {
      if (session === current) liveText.value = text;
    });
    timer = setInterval(() => { elapsed.value = Math.min(60, Math.floor((performance.now() - started) / 1000)); }, 200);
    limit = setTimeout(() => finish(true), 60_000);
  } catch {
    stream?.getTracks().forEach(track => track.stop());
    if (request !== sequence) return;
    finish(false);
    showClientToast(ct('无法使用麦克风，请检查权限'), 'error');
  }
}

// 捕获指针，允许手指滑出按钮后取消录音。
function beginPointer(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0 || props.disabled || phase.value !== 'idle') return;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  pointer = { id: event.pointerId, y: event.clientY };
  void start();
}

// 上滑五十像素标记取消，回到按钮附近可恢复保留。
function movePointer(event: PointerEvent) {
  if (pointer?.id === event.pointerId) swiped.value = pointer.y - event.clientY >= 50;
}

// 只响应发起这次录音的手指或鼠标。
function endPointer(event: PointerEvent, keep: boolean) {
  if (pointer?.id === event.pointerId) finish(keep);
}

watch(() => props.disabled, disabled => { if (disabled) finish(false); });
// 长段听写始终露出刚识别的文字，浮层出现或恢复时也定位到末尾。
watch([liveText, transcriptPreview], ([, preview]) => {
  if (preview) preview.scrollTop = preview.scrollHeight;
}, { flush: 'post' });
onBeforeUnmount(() => { mounted=false; finish(false); sequence++; });
</script>

<template>
  <div class="voice-input">
  <button type="button" class="ui-button voice-hold" :class="{ 'voice-recording': phase === 'recording' }" :disabled="disabled"
    :aria-label="ct('按住说话')" @pointerdown.prevent="beginPointer" @pointermove="movePointer"
    @pointerup.prevent="endPointer($event,true)" @pointercancel="endPointer($event,false)"
    @lostpointercapture="endPointer($event,false)" @contextmenu.prevent
    @keydown.space.prevent="start" @keyup.space.prevent="finish(true)"
    @keydown.enter.prevent="start" @keyup.enter.prevent="finish(true)" @keydown.esc.prevent="finish(false)" @blur="finish(false)">
    <UiIcon :name="phase === 'recording' ? 'voice-wave' : 'mic'" :size="18" />
    <span>{{ hint }}</span><span v-if="phase === 'recording'" class="voice-elapsed">{{ elapsed }}″</span>
  </button>
  <p v-if="phase === 'recording' && !swiped && liveText" ref="transcriptPreview" class="voice-live-text">{{ liveText }}</p>
  </div>
</template>

<style scoped>
.voice-hold { width:100%; touch-action:none; user-select:none; -webkit-touch-callout:none; }
.voice-hold.voice-recording { color:var(--purple); border-color:var(--purple); }
.voice-elapsed { min-width:2ch; font-variant-numeric:tabular-nums; }
.voice-input { min-width:0; }
.voice-live-text {
  position:absolute; z-index:2; inset-block-end:calc(100% + 24px); inset-inline:13px;
  box-sizing:border-box; width:max-content; max-width:min(400px, calc(100% - 26px)); max-block-size:min(7.5em, 25dvh);
  margin:0 auto; padding:10px 14px; border:1px solid var(--ui-control-border); border-radius:12px;
  background:var(--ui-panel-raised); box-shadow:0 6px 18px #0005;
  font-size:14px; line-height:1.5; white-space:pre-wrap; overflow:hidden; overflow-wrap:anywhere; pointer-events:none;
}
</style>
