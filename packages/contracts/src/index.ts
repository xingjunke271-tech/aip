import type { ClientCommerce, MembershipTerm } from './commerce.js';
export type * from './commerce.js';

export interface Character {
  id: string;
  name: string;
  description: string;
  greeting: string;
  tags: string[];
}

export interface CharacterListResponse {
  items: Character[];
  source: 'demo';
}

export interface HealthResponse {
  status: 'ok';
  service: 'aip-api';
}

export interface ReadinessResponse {
  status: 'ok' | 'degraded';
  checks: { postgres: boolean; redis: boolean; queue?: boolean };
}

export interface MediaMetadata {
  width: number | null;
  height: number | null;
  durationMs: number | null;
}

export interface UploadedFile extends MediaMetadata {
  posterPath?: string | null;
  id: string;
  path: string;
  mimeType: string;
  size: number;
}

export interface AppConfig {
  resourceDomain: string;
  /** 服务器当前 Unix 时间戳，单位毫秒。 */
  serverTimestamp: number;
}

export interface ResourceFile extends UploadedFile {
  name: string;
  tags: string[];
  version: number;
  createdAt: string;
  privateChat?: boolean;
}

type CharacterTranslationFields = { occupation: string; signature: string; description?: string };
export type CharacterTranslations = {
  source: CharacterTranslationFields;
  locales: Partial<Record<'zh-TW' | 'en' | 'ja' | 'ko', CharacterTranslationFields>>;
};

export type ManagedUser={id:string;email:string;nickname:string;signature:string;avatarPath:string|null;gender:string|null;language:string;timezone:string|null;status:'active'|'banned';banReason:string;version:number;emailVerifiedAt:string|null;lastLoginAt:string|null;createdAt:string;updatedAt:string;membership?:MembershipTerm|null;upcomingMembership?:MembershipTerm[];trialEndsAt?:string|null;starBalance?:number};
export type UserFeedback={id:string;userId:string|null;nickname:string|null;email:string|null;title:string;content?:string;category:string;contact?:string|null;status:'pending'|'processing'|'resolved'|'closed';version:number;handlerName:string|null;createdAt:string;updatedAt:string;closedAt?:string|null};
export type FeedbackEntry={id:string;kind:'reply'|'note'|'status'|'user';content:string;status:UserFeedback['status']|null;adminName:string|null;createdAt:string};
export type FeedbackDiagnostics = {
  userAgent?: string;
  platform?: string;
  device?: 'desktop' | 'tablet' | 'mobile';
  screen?: { width: number; height: number };
  viewport?: { width: number; height: number };
  pixelRatio?: number;
  language?: string;
  timezone?: string;
};
export type ClientFeedbackSummary = Pick<UserFeedback, 'id' | 'title' | 'category' | 'status' | 'createdAt' | 'updatedAt'>;
export type ClientFeedbackMessage = Pick<FeedbackEntry, 'id' | 'content' | 'createdAt'> & { kind: 'user' | 'reply' };
export type ClientFeedbackUpdate = {
  feedbackId: string;
  status: ClientFeedbackSummary['status'];
  updatedAt: string;
} & (
  | { type: 'feedback-reply'; message: ClientFeedbackMessage }
  | { type: 'feedback-status' }
);
export type ClientFeedbackDetail = ClientFeedbackSummary & {
  content: string;
  contact: string | null;
  attachments: { id: string }[];
  entries: ClientFeedbackMessage[];
  nextMessageCursor: string | null;
};
export type AdminFeedbackDetail = UserFeedback & {
  entries: FeedbackEntry[];
  diagnostics: FeedbackDiagnostics | null;
  submittedIp: string | null;
  attachments: { id: string }[];
};
export type AdminFeedbackHandleResult = Pick<UserFeedback, 'id' | 'status' | 'version' | 'updatedAt' | 'closedAt'>;

export type ClientLocale = 'zh-CN' | 'zh-TW' | 'en' | 'ja' | 'ko';
export interface ClientLanguagePreference {
  language: ClientLocale;
  languageRevision: number;
}

export interface ClientAccount {
  language?: ClientLocale | null;
  languageRevision?: number;
  id: string;
  email: string;
  nickname: string | null;
  avatarUrl: string | null;
  gender: '男' | '女' | null;
  emailVerified: boolean;
}
export type DiscoveryFilter = 'recommended' | 'men' | 'women' | 'favorites' | 'all';

export interface PublicCharacter {
  id: string;
  name: string;
  gender: '男' | '女';
  age: number;
  occupation: string;
  signature: string;
  countryRegion: string | null;
  coverUrl: string | null;
  favorited: boolean;
  canChat: boolean;
}

export type ClientRankingPeriod = 'day'|'week'|'month'|'all';
export type ClientRankingBoard = 'characters'|'users';
export interface ClientRankingScore { rank:number; score:number }
export interface ClientRankedCharacter extends ClientRankingScore { character:PublicCharacter }
export interface ClientRankedUser extends ClientRankingScore { id:string; name:string|null; avatarUrl:string|null }
export interface ClientRankingMeta {
  from:string|null; through:string;
  pagination:{nextPage:number|null};
}
export type ClientRankings =
  | (ClientRankingMeta&{board:'characters';data:ClientRankedCharacter[]})
  | (ClientRankingMeta&{board:'users';data:ClientRankedUser[];mine:{score:number;rank:number|null}|null});

export interface ClientChatConversation {
  characterId: string;
  name: string;
  coverUrl: string | null;
  canSend: boolean;
  online?: boolean;
  lastText?: string | null;
  unreadCount?: number;
  affinity?: ClientAffinity;
  ownsCompanion?: boolean;
}

export interface ClientChatProfile extends ClientChatConversation {
  details?: Pick<PublicCharacter, 'countryRegion' | 'occupation' | 'signature'> & { age: number | null; publicDescription: string };
}

export interface ClientPrivateCompanion extends ClientChatConversation {
  occupation: string;
  signature: string;
  listed: boolean;
}

export interface ClientAffinity { current: number; highest: number; stage: number; privateRole: boolean }
export interface ClientGift { id: string; name: string; icon: string; price: number; growth: number; quantity: number }
export interface ClientAssets {
  stars: number; gifted: number; paid: number; withdrawable: number; tickets: number;
  gifts: ClientGift[]; ticketPrice: number | null;
}
export interface ClientAccountOverview extends ClientCommerce {
  assets: ClientAssets;
  marketPendingRequests: number;
  asOf: string;
  localDay: string;
  timezone: string;
  languagePreference?: ClientLanguagePreference;
}
export interface ClientAccountRealtimeState extends Pick<ClientAccountOverview, 'asOf' | 'localDay' | 'membership' | 'trialEndsAt' | 'quota' | 'marketPendingRequests' | 'languagePreference'> {
  assets: Pick<ClientAssets, 'stars' | 'gifted' | 'paid' | 'withdrawable' | 'tickets'>;
}
export interface ClientAccountUpdate {
  type: 'account';
  data: Pick<ClientAccountRealtimeState, 'asOf'> & Partial<Omit<ClientAccountRealtimeState, 'asOf'>>;
}
export type ClientAssetOperation =
  | { kind: 'buy'; giftId: string; quantity: number; price: number }
  | { kind: 'send'; giftId: string; characterId: string }
  | { kind: 'buy-send'; giftId: string; characterId: string; price: number }
  | { kind: 'buy-ticket'; quantity: number; price: number }
  | { kind: 'buy-chat'; stars: 10 | 50 | 100 };
export interface ClientAssetResult {
  assets: ClientAssets; affinity?: ClientAffinity; paidStars: number;
  sources: { gifted: number; paid: number; withdrawable: number };
  message?: ClientChatMessage;
}

export interface ManagedAssetItem {
  id: string;
  kind: 'gift' | 'ticket';
  name: string;
  icon: string;
  price: number;
  growth: number;
  sortOrder: number;
  enabled: boolean;
  version: number;
}

export interface ManagedAffinityEvent {
  sourceId: string;
  userId: string;
  userName: string | null;
  characterId: string;
  characterName: string | null;
  source: 'chat' | 'gift';
  units: number;
  current: number;
  highest: number;
  createdAt: string;
}

export interface ClientChatDeliveryCursor { at: string; id: string }
export type ClientMarketAction =
  | {kind:'list';characterId:string;price:number}
  | {kind:'share';characterId:string}
  | {kind:'request';characterId:string;price:number;note:string}
  | {kind:'withdraw'|'join'|'accept'|'reject'|'cancel'|'buy';offerId:string};

export interface ClientMarketOffer {
  id:string;
  characterId:string;
  name:string;
  occupation:string;
  signature:string;
  coverUrl:string|null;
  kind:'sale'|'share'|'request';
  status:'open'|'pending'|'accepted'|'rejected'|'cancelled'|'withdrawn'|'sold'|'expired';
  price:number|null;
  note:string|null;
  mine:boolean;
  updatedAt:string;
}
export type ClientMarketFilter = 'all'|'sale'|'share';

export interface ClientChatMemory {
  expiresAt?: string | null;
  id: string;
  text: string;
  date: string | null;
  time?: string | null;
  version: number;
  updatedAt: string;
  shared: boolean;
}
export type ClientChatMessageType = 'text' | 'image' | 'audio' | 'gift' | 'photo-action';
export interface ClientChatSettings {
  receiveVoice: boolean;
  autoUnlockVoice: boolean;
  autoUnlockImage: boolean;
}
export type ChatPhotoStatus = 'locked' | 'superseded' | 'pending' | 'ready' | 'failed';
export interface ClientChatVoice { generation?: MediaGenerationEstimate | null; status: 'locked' | 'pending' | 'ready' | 'failed'; durationMs?: number; cost?: number; playbackUrl?: string | null }
export interface ClientChatVoiceState extends ClientChatVoice { id: string; text?: string }
export interface ChatPhotoSize { width: number; height: number }
export type ImageGenerationEstimate = MediaGenerationEstimate;
export interface MediaGenerationEstimate { submittedAt: string; estimatedDurationMs: number }
export interface ClientChatPhotoState { id: string; status: ChatPhotoStatus; photoSize?: ChatPhotoSize | null; photoGeneration?: ImageGenerationEstimate | null }
export interface ChatPhotoPreset { id: string; name: string; description: string; prompt: string }
export interface ChatPhotoSettings { version: number; cost: number; presets: ChatPhotoPreset[] }
export interface ClientChatPhotoOffer {
  version: number;
  cost: number;
  available: boolean;
  eligible: boolean;
  presets: Omit<ChatPhotoPreset,'prompt'>[];
}
export type ClientChatPhotoSelection =
  | { kind: 'preset'; presetId: string }
  | { kind: 'custom'; description: string }
  | { kind: 'card'; photoId: string };
export interface ClientAlbumPhoto { id: string; characterId: string; characterName: string; description: string; finishedAt: string }

export interface ClientChatMessage {
  id: string;
  role: 'user' | 'assistant';
  type?: ClientChatMessageType;
  text: string;
  visibleAt: string;
  quote?: { id: string; text?: string };
  read?: boolean;
  photo?: ChatPhotoStatus;
  photoSize?: ChatPhotoSize | null;
  photoGeneration?: ImageGenerationEstimate | null;
  voice?: ClientChatVoice;
}

export interface ClientChatPhotoSubmission {
  data: ClientChatMessage;
  actionMessage?: ClientChatMessage;
}

export interface ClientChatHistory {
  privateMode: boolean;
  messages: ClientChatMessage[];
  beforeMessageId?: string | null;
  nextAfterMessageId?: string | null;
}

export interface ClientChatState {
  typing: boolean;
  awaiting: boolean;
  pendingReplyCount: number;
  privateMode: boolean;
}

export interface ClientChatUpdate {
  type: 'chat';
  characterId: string;
  privateMode?: boolean;
  messages?: ClientChatMessage[];
  photos?: ClientChatPhotoState[];
  voices?: ClientChatVoiceState[];
  readMessageIds?: string[];
  readThrough?: ClientChatDeliveryCursor | null;
  unreadCount?: number;
  affinity?: ClientAffinity;
  canSend?: boolean;
  ownsCompanion?: boolean;
  state?: ClientChatState;
}

export interface ClientChatSocketReady {
  type: 'ready';
  unread: { characterId: string; unreadCount: number }[];
}

/** 客户端业务错误使用稳定代码驱动操作，文案随请求语言变化。 */
export type ClientErrorResponse = { error:{code:string;message:string}; requestId:string };
