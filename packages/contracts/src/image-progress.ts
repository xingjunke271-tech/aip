import type { ImageGenerationEstimate } from './index.js';

/** 按预计耗时逐渐减速，实际完成前最多显示 99%。 */
export function imageGenerationPercent(estimate: ImageGenerationEstimate | null | undefined, nowMs: number) {
  if (!estimate || !(estimate.estimatedDurationMs > 0)) return 0;
  const elapsedMs = nowMs - Date.parse(estimate.submittedAt);
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 0;
  return Math.min(99, Math.floor(100 * (1 - 10 ** (-elapsedMs / estimate.estimatedDurationMs))));
}
