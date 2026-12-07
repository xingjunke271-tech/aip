import { computed, ref, watch } from 'vue';
import type { MediaGenerationEstimate } from '@aip/contracts';
import { imageGenerationPercent as generationPercent } from '@aip/contracts/image-progress';

/** 根据提交时间更新可见气泡的进度，并在收到完成状态后短暂显示满格。 */
export function useMediaProgress(props: {
  status?: string;
  active?: boolean;
  estimate?: MediaGenerationEstimate | null;
}) {
  const now = ref(Date.now());
  const showCompletion = ref(false);
  const percent = computed(() => props.status === 'ready' ? 100 : generationPercent(props.estimate, now.value));
  watch(() => [props.status, props.active] as const, ([status, active], previous, onCleanup) => {
    showCompletion.value = false;
    if (!active) return;
    if (status === 'pending') {
      now.value = Date.now();
      const timer = window.setInterval(() => { now.value = Date.now(); }, 250);
      onCleanup(() => window.clearInterval(timer));
    } else if (status === 'ready' && previous?.[0] === 'pending' && previous[1]) {
      showCompletion.value = true;
      const timer = window.setTimeout(() => { showCompletion.value = false; }, 320);
      onCleanup(() => window.clearTimeout(timer));
    }
  }, { immediate: true });
  return { percent, showCompletion };
}
