export type ReplyKind = "text" | "voice" | "image" | "video";

// 语音照片先按聊天额度发卡片，视频保留原有余额降级规则。
export function planChatReply(
  kind: ReplyKind,
  tickets: number,
  cost: number,
  quota: number,
) {
  if (kind === "voice" || kind === "image")
    return { kind, ticketCost: 0, messageCost: quota > 0 ? 1 : 0, fallback: false, blocked: quota <= 0 };
  if (kind !== "text" && tickets >= cost)
    return { kind, ticketCost: cost, messageCost: 0, fallback: false };
  return {
    kind: "text" as const,
    ticketCost: 0,
    messageCost: quota > 0 ? 1 : 0,
    fallback: kind !== "text",
    blocked: quota <= 0,
  };
}

// 在原型中演示 AI 选择回复形式，正式选择由模型按上下文决定。
export function chooseDemoReplyKind(
  text: string,
  voiceUnlocked: boolean,
  previousWasVoice: boolean,
): "text" | "voice" {
  if (!voiceUnlocked || /文字|别.*语音|不方便听|不要.*语音/.test(text))
    return "text";
  return /听.*声音|语音|晚安|想你/.test(text) ||
    (!previousWasVoice && /累|难过/.test(text))
    ? "voice"
    : "text";
}
