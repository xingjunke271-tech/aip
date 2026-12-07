import type { MembershipBenefits, MembershipTier } from "./membershipConfig";

export type CheckInTier = MembershipTier | "free";
export interface CheckInReward {
  freeMessages: number;
  coins: number;
  tickets: number;
  gift: "coffee" | "chocolate" | "musicbox" | null;
}
export interface CheckInRecord {
  date: string;
  day: number;
  tier: CheckInTier;
  reward: CheckInReward;
}

// 按账号时区生成稳定的本地日期键。
export function localDateKey(now: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const read = (type: string) =>
    parts.find((part) => part.type === type)!.value;
  return `${read("year")}-${read("month")}-${read("day")}`;
}

// 计算下一次可领取的周期天数，同日或日期回退不允许重复领取。
export function nextCheckInDay(
  today: string,
  last: CheckInRecord | null,
): number | null {
  if (!last) return 1;
  const elapsed = Date.parse(today) - Date.parse(last.date);
  if (elapsed <= 0) return null;
  return elapsed === 86_400_000 ? (last.day % 7) + 1 : 1;
}

// 按领取身份计算基础奖励，并叠加第 3 天加赠或第 7 天礼物。
export function getCheckInReward(
  tier: CheckInTier,
  day: number,
  benefits: Pick<MembershipBenefits, "checkInTickets">,
): CheckInReward {
  const multiplier = day === 3 ? 2 : 1;
  return {
    freeMessages: tier === "free" ? 6 * multiplier : 0,
    coins: 0,
    tickets: tier === "free" ? 0 : benefits.checkInTickets * multiplier,
    gift:
      day === 7
        ? ({ free: "coffee", plus: "chocolate", plusx5: "musicbox" } as const)[
            tier
          ]
        : null,
  };
}

// 生成可领取的签到记录，重复或倒退日期不生成奖励。
export function createCheckInClaim(
  today: string,
  last: CheckInRecord | null,
  tier: CheckInTier,
  benefits: Pick<MembershipBenefits, "checkInTickets">,
): CheckInRecord | null {
  const day = nextCheckInDay(today, last);
  return day === null
    ? null
    : { date: today, day, tier, reward: getCheckInReward(tier, day, benefits) };
}

// 将签到奖励转为统一的客户端展示文案。
export function describeCheckInReward(reward: CheckInReward): string[] {
  const parts: string[] = [];
  if (reward.freeMessages) parts.push(`免费聊天 +${reward.freeMessages} 条`);
  if (reward.coins) parts.push(`星币 +${reward.coins}`);
  if (reward.tickets) parts.push(`心动券 +${reward.tickets} 张`);
  if (reward.gift)
    parts.push(
      `${{ coffee: "暖心咖啡", chocolate: "心动巧克力", musicbox: "时光音乐盒" }[reward.gift]} ×1`,
    );
  return parts;
}
