export type MembershipTier = 'plus' | 'plusx5';
export type MembershipPeriod = 1 | 3 | 12;

export type AdminCommerceGrant = { requestId: string; reason: string } & (
  {kind:'recharge'; stars:number} | {kind:'membership'; tier:MembershipTier; months:MembershipPeriod}
);

export interface RechargePackage {
  id: string;
  name: string;
  priceCents: number;
  stars: number;
  enabled: boolean;
  version: number;
}

export interface MembershipPackage {
  months: MembershipPeriod;
  plusPriceCents: number;
  plusx5PriceCents: number;
  enabled: boolean;
  version: number;
}

export interface MembershipBenefits {
  dailyChats: number;
  version: number;
}

export interface MembershipTerm {
  tier: MembershipTier;
  months: MembershipPeriod;
  startAt: string;
  endAt: string;
  dailyChats: number;
  checkInTickets: number;
}

export interface CommerceOffer {
  id: string;
  name: string;
  priceCents: number;
  version: number;
  stars?: number;
  tier?: MembershipTier;
  months?: MembershipPeriod;
  dailyChats?: number;
  checkInTickets?: number;
}

export interface ChatAllowance { checkIn: number; daily: number; permanent: number }

export interface CheckInReward {
  chats: number;
  tickets: number;
  gift: string | null;
  gifts?: string[];
}

export interface CheckInStatus {
  position: number;
  claimed: boolean;
  reward: CheckInReward;
  supplement: Pick<CheckInReward,'tickets'|'gift'> | null;
}

export interface ClientCommerce {
  checkoutEnabled: boolean;
  offers: CommerceOffer[];
  membership: MembershipTerm | null;
  upcoming: MembershipTerm[];
  trialEndsAt: string | null;
  quota: ChatAllowance;
  checkIn: CheckInStatus;
}

export interface CommerceOrder {
  id: string;
  kind: 'recharge' | 'membership';
  payment: 'simulation' | 'admin';
  status: 'paid';
  quote: CommerceOffer;
  term: MembershipTerm | null;
  paidAt: string;
}

export interface ManagedCommerceOrder extends CommerceOrder {
  userId: string;
  email: string | null;
  nickname: string | null;
  operator?: string | null;
  reason?: string | null;
}
