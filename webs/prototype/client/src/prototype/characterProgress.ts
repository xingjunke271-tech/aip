export { formatProgress, getProgressStage, progressStages } from "@client/utils/characterProgress";

export interface CharacterProgress {
  progress: number;
  maxProgress?: number;
  access: "public" | "owned" | "locked" | "shared";
  listing: "sale" | "share" | null;
}

export const characterActions = {
  gift: { at: 10, label: "送礼物", icon: "gift" },
  image: { at: 30, label: "拍照", icon: "image" },
  voice: { at: 30, label: "语音消息", icon: "mic" },
  video: { at: 50, label: "动态视频", icon: "video" },
  call: { at: 50, label: "语音通话", icon: "phone" },
  cover: { at: 100, label: "更换人物外观", icon: "image" },
  advanced: { at: 80, label: "私密模式", icon: "spark" },
} as const;
export type CharacterAction = keyof typeof characterActions;

// 读取历史已解锁门槛，好感度下降时保留既有功能资格。
export function getUnlockedProgress(character: CharacterProgress) {
  return Math.max(
    character.progress,
    character.maxProgress ?? character.progress,
  );
}

// 判断角色当前是否允许互动，完全攻略不替代持有或共享授权。
export function hasCharacterInteraction(character: CharacterProgress) {
  return (
    character.access !== "locked" &&
    !(character.access === "owned" && character.listing === "sale")
  );
}

// 同时校验好感度门槛与角色权限，更换封面仅限持有人。
export function canUseCharacterAction(
  character: CharacterProgress,
  action: CharacterAction,
) {
  if (getUnlockedProgress(character) < characterActions[action].at)
    return false;
  return action === "cover"
    ? character.access === "owned"
    : hasCharacterInteraction(character);
}


