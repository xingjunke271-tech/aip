import { getProgressStage } from "./characterProgress";

// 按当前阶段的聊天倍率结算演示好感度。
export function settleChatScore(progress: number, rawDelta: number) {
  if (progress >= 100 || !Number.isFinite(rawDelta) || rawDelta <= 0) {
    return progress;
  }
  // 原型使用自己的演示加分上限。
  const current = Math.round(progress * 100);
  const scaled = Math.round(Math.min(2, rawDelta) * 100) * getProgressStage(current / 100).chatScoreMultiplier;
  return Math.min(10000, current + Math.floor(scaled)) / 100;
}

