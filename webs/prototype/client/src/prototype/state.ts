import { computed, reactive, ref } from "vue";
import { settleChatScore } from "./chatScoring";
import {
  createCheckInClaim,
  describeCheckInReward,
  localDateKey,
  nextCheckInDay,
  type CheckInRecord,
} from "./checkInRewards";
import { planCoinSpend, formatCoinSpend, type CoinPurpose } from "./coinWallet";
export { formatCoinSpend } from "./coinWallet";
import {
  characterActions,
  canUseCharacterAction,
  hasCharacterInteraction,
  type CharacterAction,
} from "./characterProgress";
export {
  characterActions,
  canUseCharacterAction,
  getProgressStage,
  getUnlockedProgress,
} from "./characterProgress";
import {
  membershipPlans,
  type MembershipBenefits,
  type MembershipTier,
  type MembershipPeriod,
} from "./membershipConfig";
export {
  membershipPlans,
  membershipPeriods,
  getMembershipBenefits,
  getMembershipPrice,
  type MembershipTier,
  type MembershipPeriod,
} from "./membershipConfig";

export interface DemoCharacter {
  id: string;
  online?: boolean;
  name: string;
  english: string;
  age: number;
  gender: "女" | "男";
  occupation: string;
  countryRegion?: string;
  quote: string;
  description: string;
  progress: number;
  access: "public" | "owned" | "locked" | "shared";
  listing: "sale" | "share" | null;
  price: number;
  favorite: boolean;
  maxProgress: number;
  giftCount: number;
  cover?: string;
}
export const chatDrafts = reactive<Record<string, string>>({});

export interface DemoMessage {
  mediaCard?: { kind: "voice" | "image"; status: "locked" | "generating" | "ready" | "failed"; cost: number; content: string };
  awaitingOnline?: boolean;
  id: number;
  role: "user" | "character";
  text: string;
  image?: string;
  voice?: { seconds: number };
  call?: { seconds: number; connected: boolean; playbackText: string };
  notice?: string;
  createdAt?: number;
}
export type DialogKind =
  | "detail"
  | "gift"
  | "buy-gift"
  | "buy-messages"
  | "buy-tickets"
  | "image"
  | "memory"
  | "progress"
  | "voice"
  | "video"
  | "call"
  | "cover"
  | "advanced"
  | "purchase-request"
  | "trade"
  | "list"
  | "withdraw"
  | "membership"
  | "recharge"
  | "feedback";

export const giftCatalog = [
  {
    id: "coffee",
    name: "暖心咖啡",
    symbol: "☕",
    growth: 2,
    price: 20,
    description: "给忙碌的一天，留一点温暖。",
    color: "#d3b28d",
  },
  {
    id: "chocolate",
    name: "心动巧克力",
    symbol: "🍫",
    growth: 3,
    price: 35,
    description: "把今天的小甜蜜，分一半给你。",
    color: "#d5a1b2",
  },
  {
    id: "rose",
    name: "心意玫瑰",
    symbol: "🌹",
    growth: 5,
    price: 60,
    description: "有些心意，想用一朵花告诉你。",
    color: "#e4a2b9",
  },
  {
    id: "bouquet",
    name: "星光花束",
    symbol: "💐",
    growth: 8,
    price: 100,
    description: "愿你每一个平凡日子都被点亮。",
    color: "#c6b0e8",
  },
  {
    id: "musicbox",
    name: "时光音乐盒",
    symbol: "🎶",
    growth: 10,
    price: 150,
    description: "把属于我们的旋律，轻轻收藏。",
    color: "#a8c3df",
  },
  {
    id: "necklace",
    name: "星愿项链",
    symbol: "💎",
    growth: 15,
    price: 240,
    description: "想把这份特别，放在离你最近的地方。",
    color: "#e2c296",
  },
] as const;
export type GiftId = (typeof giftCatalog)[number]["id"];

export const characters = reactive<DemoCharacter[]>([
  {
    id: "su",
    countryRegion: "CN",
    online: false,
    name: "苏棠",
    english: "SU TANG",
    age: 24,
    gender: "女",
    occupation: "甜品工作室主理人",
    quote: "今天的甜度刚刚好，想分你一半。",
    description:
      "清晨研究新口味，傍晚把卖剩的小蛋糕分给邻居。笑点很低，也会认真听完你的烦恼；喜欢用小小的惊喜表达在意。",
    progress: 0,
    access: "public",
    listing: null,
    price: 0,
    favorite: false,
    maxProgress: 0,
    giftCount: 0,
  },
  {
    id: "jiang",
    name: "江野",
    english: "JIANG YE",
    age: 27,
    gender: "男",
    occupation: "旅行摄影师",
    quote: "不用想好目的地，一起走走就很好。",
    description:
      "习惯用镜头记录街巷和陌生人的笑脸。看起来随性，约好的事却从不含糊。会带你发现熟悉城市里没留意过的风景。",
    progress: 0,
    access: "public",
    listing: null,
    price: 0,
    favorite: false,
    maxProgress: 0,
    giftCount: 0,
  },
  {
    id: "wen",
    countryRegion: "fictional",
    name: "温知夏",
    english: "WEN ZHIXIA",
    age: 26,
    gender: "女",
    occupation: "自由插画师",
    quote: "如果今天是一种颜色，你会选哪一种？",
    description:
      "桌上总放着画到一半的速写本。慢热但不疏远，熟悉后会分享古灵精怪的想法，擅长发现平凡生活里值得珍藏的细节。",
    progress: 0,
    access: "public",
    listing: null,
    price: 0,
    favorite: false,
    maxProgress: 0,
    giftCount: 0,
  },
  {
    id: "gu",
    name: "顾言",
    english: "GU YAN",
    age: 29,
    gender: "男",
    occupation: "天文馆讲解员",
    quote: "星星很远，但我想听的故事就在这里。",
    description:
      "讲起宇宙有说不完的故事，生活中却很踏实。偶尔一本正经地开玩笑，愿意陪你把大问题慢慢拆成小事情。",
    progress: 0,
    access: "public",
    listing: null,
    price: 0,
    favorite: false,
    maxProgress: 0,
    giftCount: 0,
  },
  {
    id: "lin",
    countryRegion: "CN",
    name: "林间",
    english: "LIN JIAN",
    age: 26,
    gender: "女",
    occupation: "独立书店主理人",
    quote: "今天的日落很漂亮，但我更想听你说说今天。",
    description:
      "经营着街角的一间小书店。喜欢雨天、手冲咖啡，还有书页间不经意留下的句子。她总能记住你随口提起的小事。",
    progress: 68,
    access: "public",
    listing: null,
    price: 0,
    favorite: false,
    maxProgress: 68,
    giftCount: 0,
  },
  {
    id: "shen",
    name: "沈屿",
    english: "SHEN YU",
    age: 28,
    gender: "男",
    occupation: "建筑设计师",
    quote: "不急，我们有很多时间，慢慢把日子过成喜欢的样子。",
    description:
      "工作时认真，生活里却藏着一点孩子气。习惯记下沿途的风景，也愿意陪你一起走没有计划的路。",
    progress: 100,
    access: "owned",
    listing: null,
    price: 0,
    favorite: true,
    maxProgress: 100,
    giftCount: 0,
  },
  {
    id: "yue",
    name: "许愿",
    english: "XU YUAN",
    age: 25,
    gender: "女",
    occupation: "花艺设计师",
    quote: "给平凡的日子加一点花，也加一点你。",
    description:
      "相信每一天都值得被认真装点。她的小花店没有固定营业时间，却总会为喜欢的人留一盏灯。",
    progress: 100,
    access: "locked",
    listing: "sale",
    price: 1200,
    favorite: true,
    maxProgress: 100,
    giftCount: 0,
  },
  {
    id: "lu",
    name: "陆星野",
    english: "LU XINGYE",
    age: 27,
    gender: "男",
    occupation: "独立音乐人",
    quote: "刚写了一段旋律，想让你做第一个听见的人。",
    description:
      "把白天的心事写进深夜的旋律。看起来不爱说话，却会用自己的方式，认真回应每一次靠近。",
    progress: 100,
    access: "locked",
    listing: "share",
    price: 180,
    favorite: false,
    maxProgress: 100,
    giftCount: 0,
  },
]);
export const account = reactive({
  nickname: "小予",
  gender: null as "男" | "女" | null,
  avatar: "",
  signature: "把日常过成值得心动的小事。",
  completedCharacterIds: ["shen"],
  completedCharacterDates: {
    shen: localDateKey(new Date(Date.now() - 86_400_000), "Asia/Shanghai"),
  } as Record<string, string>,
  timezone: "Asia/Shanghai",
  language: "zh-CN",
  quotaDate: localDateKey(new Date(), "Asia/Shanghai"),
  coins: 2840,
  bonusCoins: 0,
  withdrawableCoins: 360,
  free: 0,
  memberQuota: 0,
  purchased: 200,
  gifts: {
    coffee: 3,
    chocolate: 2,
    rose: 5,
    bouquet: 1,
    musicbox: 1,
    necklace: 0,
  } as Record<GiftId, number>,
  mediaTickets: 3,
  receiveVoiceMessages: true,
  autoUnlockVoice: false,
  autoUnlockImage: false,
  lastCheckIn: null as CheckInRecord | null,
  member: null as MembershipTier | null,
  memberPeriod: null as MembershipPeriod | null,
  memberQuotaGranted: 0,
  memberBenefits: null as MembershipBenefits | null,
  frozenCoins: 0,
});
export const signedToday = computed(
  () => account.lastCheckIn?.date === account.quotaDate,
);
export const checkInCycleDay = computed(
  () =>
    nextCheckInDay(account.quotaDate, account.lastCheckIn) ??
    account.lastCheckIn?.day ??
    1,
);
export const currentMembership = computed(() => {
  const plan = membershipPlans.find((item) => item.id === account.member);
  return plan && account.memberBenefits
    ? { ...plan, ...account.memberBenefits }
    : undefined;
});
export const totalQuota = computed(
  () => account.free + account.memberQuota + account.purchased,
);
export const platformBalance = computed(() => account.coins);
// 当前账号各角色的私密模式开关，仅保存本轮原型状态。
export const privateModes = reactive<Record<string, boolean>>({});
export const messages = reactive<Record<string, DemoMessage[]>>({
  su: [
    {
      id: 10,
      role: "character",
      text: "刚试了一款海盐焦糖小蛋糕，甜度终于对了。你平时更喜欢巧克力，还是水果味？",
    },
  ],
  jiang: [
    {
      id: 11,
      role: "character",
      text: "今天绕进一条小巷，拍到了趴在窗台晒太阳的猫。你会为了好看的风景，特意多走一段路吗？",
    },
  ],
  wen: [
    {
      id: 12,
      role: "character",
      text: "刚画了一扇有晚霞的窗，窗边还空着。你觉得那里该放一盆花，还是一只打瞌睡的猫？",
    },
  ],
  gu: [
    {
      id: 13,
      role: "character",
      text: "今晚的云有点厚，观星计划暂时改成聊天。你小时候有没有认真想过，星星上会住着什么？",
    },
  ],
  yue: [{ id: 3, role: "user", text: "上次说的那束花，我还记得。" }],
  lin: [
    {
      id: 1,
      role: "character",
      text: "你来啦。刚把书店的灯调暖了一点，今天想听你聊聊。☕",
    },
  ],
  shen: [
    {
      id: 2,
      role: "character",
      text: "给你留了靠窗的位置。忙了一天，过来坐一会儿吧。",
    },
  ],
});
export const memories = reactive<Record<string, string[]>>({
  lin: ["喜欢下雨天在家读书", "咖啡喜欢少糖、加燕麦奶"],
  shen: ["喜欢没有计划的散步"],
  yue: [],
  lu: [],
});
export interface DemoPhoto {
  id: number;
  characterId: string;
  name: string;
  image: string;
  createdAt: number;
}
export const album = reactive<DemoPhoto[]>([]);
export const orders = reactive<
  {
    id: number;
    title: string;
    amount: string;
    status: string;
    funding?: string;
  }[]
>([]);
export const purchaseRequests = reactive<
  {
    id: number;
    characterId: string;
    amount: number;
    note: string;
    status:
      | "pending"
      | "accepted"
      | "rejected"
      | "withdrawn"
      | "completed"
      | "unavailable";
    incoming?: boolean;
  }[]
>([
  {
    id: 1001,
    characterId: "shen",
    amount: 900,
    note: "你好，希望以这个价格购买沈屿。",
    status: "pending",
    incoming: true,
  },
]);
export const dialog = ref<{
  kind: DialogKind;
  characterId?: string;
  giftId?: GiftId;
} | null>(null);
export const toast = ref("");
let toastTimer: ReturnType<typeof setTimeout> | undefined;

// 获取原型角色，未知编号返回空值。
export function findCharacter(id: string) {
  return characters.find((c) => c.id === id);
}
// 获取角色插画的本地资源地址。
export function portrait(id: string) {
  return `/portraits/${id}.png`;
}
// 获取角色展示封面，未更换时使用默认立绘。
export function characterCover(id: string) {
  return findCharacter(id)?.cover ?? portrait(id);
}
// 判断当前演示账号是否有权与角色互动。
export function canChat(c: DemoCharacter) {
  return hasCharacterInteraction(c);
}
// 打开业务弹窗，角色操作先校验好感度与互动资格。
export function openDialog(kind: DialogKind, characterId?: string) {
  const character = characterId ? findCharacter(characterId) : undefined;
  if (kind in characterActions) {
    if (!character) return;
    const action = kind as CharacterAction;
    if (!canUseCharacterAction(character, action)) {
      dialog.value = { kind: "progress", characterId };
      return;
    }
  }
  dialog.value = { kind, characterId };
}
// 记录私人角色购买申请，未获同意前不扣币、不改变互动权限。
export function requestCharacterPurchase(
  c: DemoCharacter,
  amount: number,
  note: string,
) {
  if (
    !account.member ||
    c.access !== "locked" ||
    c.progress !== 100 ||
    !Number.isSafeInteger(amount) ||
    amount <= 0
  )
    return false;
  if (
    purchaseRequests.some(
      (request) =>
        request.characterId === c.id &&
        !request.incoming &&
        ["pending", "accepted"].includes(request.status),
    )
  )
    return false;
  purchaseRequests.unshift({
    id: Date.now(),
    characterId: c.id,
    amount,
    note: note.trim().slice(0, 200),
    status: "pending",
  });
  notify("购买申请已记录，等待持有人处理；未扣除星币");
  return true;
}
// 显示短暂操作反馈。
export function notify(text: string) {
  toast.value = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.value = "";
  }, 3500);
}
// 切换角色收藏状态。
export function toggleFavorite(c: DemoCharacter) {
  c.favorite = !c.favorite;
  notify(c.favorite ? "已加入心动收藏" : "已取消收藏");
}
// 按账号日界线刷新聊天额度与礼物日增长，不自动发放签到奖励。
export function refreshDailyEntitlements(now = new Date()) {
  const today = localDateKey(now, account.timezone);
  if (today <= account.quotaDate) return;
  account.quotaDate = today;
  account.free = 0;
  account.memberQuota = currentMembership.value?.dailyQuota ?? 0;
  account.memberQuotaGranted = account.memberQuota;
  for (const character of characters) {
    character.giftCount = 0;
  }
}

// 按七天周期领取当前身份的签到奖励，重复签到不再次发放。
export function checkIn() {
  refreshDailyEntitlements();
  const claim = createCheckInClaim(
    account.quotaDate,
    account.lastCheckIn,
    account.member ?? "free",
    currentMembership.value ?? { checkInTickets: 0 },
  );
  if (!claim) return;
  const reward = claim.reward;
  account.lastCheckIn = claim;
  account.free += reward.freeMessages;
  account.mediaTickets += reward.tickets;
  if (reward.gift) account.gifts[reward.gift]++;
  const description =
    describeCheckInReward(reward).join(" · ") || "今日签到完成";
  orders.unshift({
    id: Date.now(),
    title: `签到奖励 · 第 ${claim.day} 天`,
    amount: description,
    status: `已领取 · ${claim.date} · ${currentMembership.value?.name ?? "普通用户"}`,
    funding: reward.freeMessages
      ? "免费聊天额度次日 00:00 过期"
      : "星币仅限自营消费 · 心动券永久有效",
  });
  notify(`签到成功：${description}`);
}
// 按免费、会员、购买顺序扣减一条演示聊天额度。
export function consumeMessage() {
  refreshDailyEntitlements();
  if (account.free > 0) account.free--;
  else if (account.memberQuota > 0) account.memberQuota--;
  else if (account.purchased > 0) account.purchased--;
  else return false;
  return true;
}
// 结算聊天或礼物增长，保留已解锁功能并在 100 时私有化。
export function growProgress(
  c: DemoCharacter,
  points: number,
  source: "chat" | "gift",
) {
  if (!canChat(c) || (source === "gift" && !canUseCharacterAction(c, "gift")))
    return;
  if (c.progress === 100) return;
  if (source === "chat") {
    c.progress = settleChatScore(c.progress, points);
  } else {
    const gain = Math.max(
      0,
      Math.min(points, 100 - c.progress),
    );
    if (c.giftCount >= 2 || points > 100 - c.progress) return;
    c.progress += gain;
    c.giftCount++;
  }
  c.maxProgress = Math.max(c.maxProgress, c.progress);
  if (c.progress === 100) {
    if (!account.completedCharacterIds.includes(c.id)) {
      account.completedCharacterIds.push(c.id);
      account.completedCharacterDates[c.id] = localDateKey(
        new Date(),
        "Asia/Shanghai",
      );
    }
    c.access = "owned";
    notify(`${c.name}已完全攻略，成为你的私人角色`);
  }
}
// 按用途扣除原型星币并同步扣减来源额度。
export function spendCoins(amount: number, purpose: CoinPurpose = "platform") {
  const spent = planCoinSpend(account, amount, purpose);
  if (!spent) {
    notify(
      purpose === "market"
        ? "可交易星币不足，赠送额度不可用于角色交易"
        : "星币余额不足，可在个人中心充值星币",
    );
    return null;
  }
  account.bonusCoins -= spent.bonusCoins;
  account.withdrawableCoins -= spent.withdrawableCoins;
  account.coins -= spent.coins;
  return spent;
}
// 购买一件原型礼物并加入背包，记录对应虚拟币订单。
export function buyGift(id: GiftId) {
  const gift = giftCatalog.find((item) => item.id === id);
  if (!gift) return false;
  const spent = spendCoins(gift.price);
  if (!spent) return false;
  account.gifts[id]++;
  orders.unshift({
    id: Date.now(),
    title: `购买礼物 · ${gift.name}`,
    amount: formatCoinSpend(spent),
    status: "已放入背包 · 1 件",
  });
  notify(`${gift.name}已放入背包`);
  return true;
}
// 校验会员资格，购买角色或进入共享陪伴，保留已有聊天与记忆。
export function acquireCharacter(c: DemoCharacter) {
  if (!account.member) { notify("开通会员后可购买或体验共享角色"); return false; }
  if (!c.listing || c.access === "owned") return false;
  const sharing = c.listing === "share";
  if (!sharing && c.access !== "locked") return false;
  if (!sharing) {
    const spent = spendCoins(c.price, "market");
    if (!spent) return false;
    orders.unshift({ id: Date.now(), title: `购入 · ${c.name}`, amount: `−${c.price} 星币`, status: "已完成", funding: formatCoinSpend(spent) });
  }
  c.access = sharing ? "shared" : "owned";
  c.progress = 100;
  if (!sharing) c.listing = null;
  if (!messages[c.id]?.length) messages[c.id] = [{ id: Date.now(), role: "character", text: `${c.name}向你走近，微微一笑。「很高兴你来了，今天想一起做些什么？」` }];
  memories[c.id] ??= [];
  notify(sharing ? "已开启共享陪伴" : "购买成功，好感度保持 100");
  return true;
}

// 处理购买申请的同意、拒绝、撤回及确认成交，重复操作不重复扣款。
export function processPurchaseRequest(
  id: number,
  action: "accept" | "reject" | "withdraw" | "pay",
) {
  const request = purchaseRequests.find((item) => item.id === id);
  if (!request || !["pending", "accepted"].includes(request.status))
    return false;
  const character = findCharacter(request.characterId);
  if (
    !character ||
    character.access !== (request.incoming ? "owned" : "locked")
  ) {
    request.status = "unavailable";
    notify("角色归属已变化，申请已失效");
    return false;
  }
  if (action === "withdraw") {
    request.status = "withdrawn";
    return true;
  }
  if (request.incoming && account.member !== "plusx5") {
    notify("出售角色需要 PLUS ×5");
    return false;
  }
  if (action === "accept" || action === "reject") {
    if (request.status !== "pending") return false;
    request.status = action === "accept" ? "accepted" : "rejected";
    notify(
      action === "accept" ? "已同意出价，等待买方确认付款" : "已拒绝购买申请",
    );
    return true;
  }
  if (request.status !== "accepted") return false;
  if (!request.incoming && !account.member) {
    notify("开通会员后才可购买角色");
    return false;
  }
  if (!request.incoming && !spendCoins(request.amount, "market")) return false;
  if (request.incoming) {
    account.coins += request.amount;
    account.withdrawableCoins += request.amount;
  }
  character.access = request.incoming ? "locked" : "owned";
  character.listing = null;
  character.progress = character.maxProgress = 100;
  request.status = "completed";
  for (const other of purchaseRequests) {
    if (
      other.id !== id &&
      other.characterId === character.id &&
      ["pending", "accepted"].includes(other.status)
    )
      other.status = "unavailable";
  }
  orders.unshift({
    id: Date.now(),
    title: (request.incoming ? "售出 · " : "申请购入 · ") + character.name,
    amount: (request.incoming ? "+" : "−") + request.amount + " 星币",
    status: "已完成 · 角色归属已转移",
  });
  notify(
    request.incoming
      ? "已售出，收入已计入星币余额"
      : "购买成功，可在我的角色中查看",
  );
  return true;
}
