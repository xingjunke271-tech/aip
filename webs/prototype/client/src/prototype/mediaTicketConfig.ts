import { reactive } from "vue";

// 心动券的原型单价，单位为星币。
export const mediaTicketPrice = 5;

export const mediaTicketUses = [
  { id: "image", name: "图片", unit: "每张图片", icon: "image" },
  { id: "voice", name: "语音回复", unit: "每条 AI 语音", icon: "mic" },
  { id: "video", name: "视频", unit: "每条 5 秒 · 720P", icon: "video" },
  { id: "call", name: "语音通话", unit: "每 10 分钟", icon: "phone" },
] as const;
export type MediaTicketUse = (typeof mediaTicketUses)[number]["id"];
export type MediaTicketCosts = Record<MediaTicketUse, number>;

// 原型中的已发布消耗配置，正式业务由后台接口提供。
export const mediaTicketCosts = reactive<MediaTicketCosts>({
  image: 1,
  voice: 1,
  video: 30,
  call: 18,
});

// 校验并发布各类媒体消耗，非法输入不覆盖已发布配置。
export function publishMediaTicketCosts(
  draft: MediaTicketCosts,
): string | null {
  for (const use of mediaTicketUses) {
    if (!Number.isSafeInteger(draft[use.id]) || draft[use.id] < 1) {
      return `${use.name}的消耗数量必须为安全范围内的正整数。`;
    }
  }
  for (const use of mediaTicketUses) mediaTicketCosts[use.id] = draft[use.id];
  return null;
}
