import progressStages from '@aip/contracts/affinity-stages.json';

export { progressStages };

// 读取当前好感度所在阶段，100 属于第五阶段的私有化节点。
export function getProgressStage(progress: number) {
  return (
    [...progressStages].reverse().find((stage) => progress >= stage.min) ??
    progressStages[0]!
  );
}

// 将好感度展示为一位小数，避免取整后提前显示解锁门槛。
export function formatProgress(progress: number) {
  return (Math.floor(Math.min(100, Math.max(0, progress)) * 10 + 1e-9) / 10).toFixed(1);
}
