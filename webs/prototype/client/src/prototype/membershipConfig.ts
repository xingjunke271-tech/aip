import { reactive } from "vue";

export const membershipPlans = [
  { id: "plus", name: "PLUS", description: "让日常陪伴更从容" },
  { id: "plusx5", name: "PLUS ×5", description: "更多心动，更多陪伴" },
] as const;
export const membershipPeriods = [
  { name: "月卡", duration: "1 个月", months: 1 },
  { name: "季卡", duration: "3 个月", months: 3 },
  { name: "年卡", duration: "1 年", months: 12 },
] as const;
export type MembershipTier = (typeof membershipPlans)[number]["id"];
export type MembershipPeriod = (typeof membershipPeriods)[number]["name"];
export interface MembershipBenefits {
  checkInTickets: number;
  dailyQuota: number;
}
export interface PeriodBenefitConfig {
  prices: Record<MembershipTier, number>;
  dailyChatQuota: number;
  dailyCheckInTickets: number;
}
export type MembershipBenefitConfig = Record<
  MembershipPeriod,
  PeriodBenefitConfig
>;

// 原型中的已发布配置；正式业务改由后台接口提供。
export const membershipBenefitConfig = reactive<MembershipBenefitConfig>({
  月卡: {
    prices: { plus: 39, plusx5: 129 },
    dailyChatQuota: 50,
    dailyCheckInTickets: 2,
  },
  季卡: {
    prices: { plus: 109, plusx5: 359 },
    dailyChatQuota: 50,
    dailyCheckInTickets: 2,
  },
  年卡: {
    prices: { plus: 399, plusx5: 1299 },
    dailyChatQuota: 50,
    dailyCheckInTickets: 2,
  },
});

// 读取已发布的套餐整期人民币售价。
export function getMembershipPrice(
  tier: MembershipTier,
  period: MembershipPeriod,
): number {
  return membershipBenefitConfig[period].prices[tier];
}

// 读取套餐权益，PLUS ×5 的每日聊天和签到心动券均为基础数量五倍。
export function getMembershipBenefits(
  tier: MembershipTier,
  period: MembershipPeriod,
): MembershipBenefits {
  const config = membershipBenefitConfig[period];
  return {
    dailyQuota: config.dailyChatQuota * (tier === "plusx5" ? 5 : 1),
    checkInTickets: config.dailyCheckInTickets * (tier === "plusx5" ? 5 : 1),
  };
}

// 校验并发布套餐价格与权益，非法值不会覆盖任何已发布内容。
export function publishMembershipBenefits(
  draft: MembershipBenefitConfig,
): string | null {
  for (const { name } of membershipPeriods) {
    const config = draft[name];
    if (
      membershipPlans.some(
        ({ id }) =>
          !Number.isSafeInteger(config.prices[id]) || config.prices[id] < 1,
      )
    ) {
      return `${name}的套餐价格必须为安全范围内的正整数（人民币元）。`;
    }
    const values = [
      config.dailyChatQuota,
      config.dailyChatQuota * 5,
      config.dailyCheckInTickets,
      config.dailyCheckInTickets * 5,
    ];
    if (values.some((value) => !Number.isSafeInteger(value) || value < 0)) {
      return `${name}的赠送数量必须为非负整数，且各项五倍后的数量不能超出安全范围。`;
    }
  }
  for (const { name } of membershipPeriods) {
    const config = draft[name];
    membershipBenefitConfig[name] = {
      prices: { ...config.prices },
      dailyChatQuota: config.dailyChatQuota,
      dailyCheckInTickets: config.dailyCheckInTickets,
    };
  }
  return null;
}
