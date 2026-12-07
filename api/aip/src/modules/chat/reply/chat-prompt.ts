import { randomInt } from 'node:crypto';
import type { ClientChatMessageType, ClientLocale } from '@aip/contracts';
import type { OpenAITextInput } from '../../ai/providers/openai.js';
import type { ChatReplyType } from './chat-xml.js';
import { normalChatPrompt } from './chat-normal-prompt.js';
import { privateChatPrompt } from './chat-private-prompt.js';

type ChatTiming = { now: Date; oldestInputAt: Date | null; timezone: string | null };
type ClientChatPromptInput = {
  privateMode?: boolean;
  reminder?: {id:string;text:string;date:string|null;time:string|null};
  proactive?: { kind:string; purpose:string };
  character: string;
  characterRegion: string | null;
  userProfile: { nickname: string | null; gender: string | null };
  language: ClientLocale;
  relationshipStage: { id: number; title: string };
  replyTypes: readonly ChatReplyType[];
  voiceReplyRequired: boolean;
  timing: ChatTiming;
  summary?: string;
  memories?: readonly { id: string; text: string; date: string | null; time?: string | null; shared?: boolean }[];
  messages: readonly { role: 'user' | 'assistant'; type?: ClientChatMessageType; status?:string|null; text: string; turn?: number; sentAt?: string; replied?: boolean | null }[];
};
const acknowledgeDelayAfterMs = 5 * 60_000;
export const chatVoiceReplyMaxLength = 4000;
export const chatTextBubblePromptLimit = 32;
const chatImagePromptPrefix = '保留参考图角色的面部、发型和主要外貌特征，单一角色，3:4 竖图。画面要求：';
const relationshipGuidance: Record<number,string> = {
  1: '你们刚认识。可以友好、好奇，从眼前的话题了解对方，称呼和语气留一点分寸。',
  2: '你们聊得自在了。可以主动分享小事，接着对方提过的话聊，偶尔开个符合你性格的玩笑。',
  3: '对方开始对你有些特别。可以自然流露在意，比如提起对方说过的一件小事，或说说你们聊天时你的感受。',
  4: '你们已经熟悉彼此的表达方式。可以接住玩笑和情绪，合适时主动关心，有时一句简短回应就够了。',
  5: '你信任对方，可以坦率地表达喜欢、想念和自己的感受，也能自在地聊平常事。',
};
const characterTimezones = new Map([
  ['CN', 'Asia/Shanghai'],
  ['JP', 'Asia/Tokyo'],
  ['KR', 'Asia/Seoul'],
  ['southeast_asia', 'Asia/Bangkok'],
  ['europe', 'Europe/Paris'],
  ['north_america', 'America/New_York'],
]);
const replyLanguages: Record<ClientLocale,string> = {
  'zh-CN': '简体中文',
  'zh-TW': '繁体中文',
  en: '英语',
  ja: '日语',
  ko: '韩语',
};

type XmlAttributes = Record<string, string | number | boolean | null | undefined>;
const xmlEntities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;', '\r': '&#13;' };

// 转义用户提供的 XML 内容，并替换 XML 1.0 无法表示的字符。
function escapeChatXml(value: string) {
  return value.replace(/[&<>"'\r\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu,
    char => xmlEntities[char] ?? '\uFFFD');
}

// 将服务端提供的标量转义为属性，省略缺失值。
function chatXmlAttributes(attributes: XmlAttributes) {
  return Object.entries(attributes).map(([name, value]) =>
    value == null ? '' : ` ${name}="${escapeChatXml(String(value)).replaceAll('\n', '&#10;').replaceAll('\t', '&#9;')}"`,
  ).join('');
}

// 按本轮语言和允许类型展示短文字、语音与索图回复。
function buildChatReplyExamples(example: (typeof normalChatPrompt.examples)[ClientLocale], types: readonly ChatReplyType[],voiceRequired:boolean) {
  const { lines, voice, voiceMood, photoLines, photoVoice, photoMood, photoAlt, photoPrompt } = example;
  const textAllowed = !voiceRequired && types.includes('text');
  const audioAllowed = types.includes('audio');
  const output: string[] = [];
  const text=(body:string)=>`<text>${escapeChatXml(body)}</text>`;
  const audio=(body:string,mood:string)=>`<audio${chatXmlAttributes({mood})}>${escapeChatXml(body)}</audio>`;
  const imageAllowed=types.includes('image');
  if (textAllowed) output.push(`<replies affinity="0.2">${(imageAllowed ? [lines[1]!] : lines).map(text).join('')}</replies>`);
  if (audioAllowed) output.push(`<replies affinity="0.2">${audio(voice,voiceMood)}</replies>`);
  if (imageAllowed) {
    const image=`<image${chatXmlAttributes({ alt:photoAlt })}>${escapeChatXml(chatImagePromptPrefix+photoPrompt)}</image>`;
    const [ask, lead, followUp]=photoLines;
    if (textAllowed) output.push(`<replies affinity="0.2">${text(ask)}${text(lead)}${image}${text(followUp)}</replies>`);
    if (audioAllowed) output.push(`<replies affinity="0.2">${audio(photoVoice,photoMood)}${image}</replies>`);
    if (!output.length) output.push(`<replies affinity="0.2">${image}</replies>`);
  }
  return output.join('\n');
}

/** 按角色地区换算当地时间，地区缺少时区映射时使用东八区。 */
export function characterTimeAt(now: Date, region: string | null) {
  const timezone = characterTimezones.get(region ?? '') ?? 'Asia/Shanghai';
  const localTime = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone, dateStyle: 'short', timeStyle: 'medium' }).format(now);
  return { timezone, localTime };
}

// 将正式聊天的角色资料、可交付类型和消息组装成单个 XML 文档。
function buildChatInputXml(task: ClientChatPromptInput) {
  const { now,oldestInputAt,timezone }=task.timing;
  const characterTime = characterTimeAt(now, task.characterRegion);
  const userProfile = task.relationshipStage.id >= 2 ? chatXmlAttributes({
    nickname: task.userProfile.nickname?.trim() || undefined,
    gender: task.userProfile.gender?.trim() || undefined,
  }) : '';
  const elapsed=oldestInputAt ? Math.max(0,now.getTime()-oldestInputAt.getTime()) : null;
  const timeContext={
    now:now.toISOString(),
    user_timezone:timezone,
    character_timezone:characterTime.timezone,
    character_local_time:characterTime.localTime,
    oldest_unanswered_at:oldestInputAt?.toISOString() ?? null,
    wait_seconds:elapsed===null ? null : Math.floor(elapsed/1000),
    acknowledge_delay:elapsed!==null && elapsed>=acknowledgeDelayAfterMs,
  };
  const types=task.replyTypes.filter(type=>type!=='text'||!task.voiceReplyRequired).map(type=>`<type>${type}</type>`).join('');
  const messages = task.messages.filter(message=>message.type!=='photo-action').map(({ role, type, status, text, turn, sentAt, replied }) => {
    const attrs = chatXmlAttributes({
      role, type: type ?? 'text', status, sent_at: sentAt,
      ...(role === 'user' ? { turn, replied: replied ?? false } : {}),
    });
    return `    <message${attrs}>${escapeChatXml(text)}</message>`;
  });
  return [
    '<chat>',
    ...(task.proactive ? [`  <proactive_event${chatXmlAttributes({kind:task.proactive.kind})} />`] : []),
    `  <character_profile>${escapeChatXml(task.character)}</character_profile>`,
    `  <relationship_stage>${escapeChatXml(task.relationshipStage.title)}</relationship_stage>`,
    ...(userProfile ? [`  <user_profile${userProfile} />`] : []),
    ...(task.summary ? [`  <conversation_summary>${escapeChatXml(task.summary)}</conversation_summary>`] : []),
    ...(task.reminder ? [`  <reminder${chatXmlAttributes({date:task.reminder.date,time:task.reminder.time})}>${escapeChatXml(task.reminder.text)}</reminder>`] : []),
    '  <relevant_memories>',
    ...(task.memories ?? []).map(memory=>`    <memory${chatXmlAttributes({ id:memory.id,date:memory.date,time:memory.time,shared:memory.shared ? true : undefined })}>${escapeChatXml(memory.text)}</memory>`),
    '  </relevant_memories>',
    `  <allowed_reply_types>${types}</allowed_reply_types>`,
    `  <time_context${chatXmlAttributes(timeContext)} />`,
    '  <messages>', ...messages, '  </messages>',
    '</chat>',
  ].join('\n');
}

/** 组装实际客户端聊天使用的系统指令和 XML 输入。 */
export function buildClientChatPrompt(task: ClientChatPromptInput): OpenAITextInput {
  const template = task.privateMode ? privateChatPrompt : normalChatPrompt;
  const instructions = [
    template.intro.replace('{language}', replyLanguages[task.language]),
    `【当前关系：${task.relationshipStage.title}】${relationshipGuidance[task.relationshipStage.id] ?? ''}`,
    '结合角色性格、当前话题和对方的反应表现亲近程度。阶段提升时，延续前面聊天的语气，逐渐拉近距离。使用亲昵称呼、提起共同经历或称对方为恋人时，要有聊天中已确认的依据。',
    ...template.reply,
    ...(task.proactive ? [
      '【本轮是主动消息】用户本轮没有新发言。messages 全是历史气泡，按类型、时间和媒体状态理解。上次的请求和承诺不能当作已经完成，也不要假定用户看过照片或听过语音。',
      task.proactive.purpose,
    ] : []),
    '',
    '【本轮回复方式】只能使用 allowed_reply_types 列出的消息类型。从中选择适合本轮的类型，按以下要求组织回复。',
    ...(!task.voiceReplyRequired && task.replyTypes.includes('text') ? [`每个 <text> 的正文最多 ${chatTextBubblePromptLimit} 字符，标点和空格计入。`] : []),
    ...(task.voiceReplyRequired ? [template.voiceRequired] : []),
    ...(task.replyTypes.includes('audio') ? [template.voice.replace('{maxLength}', String(chatVoiceReplyMaxLength))] : []),
    ...(task.replyTypes.includes('image') ? [
      template.photo,
      `<image> 正文先照写「${chatImagePromptPrefix}」，随后接上本轮要拍的具体画面。固定句只写在正文中，alt 仅描述画面。`,
    ] : []),
    '',
    template.format,
    ...(task.proactive ? [] : [template.score,...template.optional]),
    ...(!task.proactive && task.relationshipStage.id >= 2 ? template.preferredName : []),
    '',
    template.exampleHeader,
    buildChatReplyExamples(template.examples[task.language],task.replyTypes,task.voiceReplyRequired),
  ].join('\n');
  return {instructions,input:buildChatInputXml(task),maxOutputTokens:1024};
}

/** 首个气泡立即发送，后续为每一条随机累计 1.5–4 秒的发送间隔。 */
export function scheduleChatReplyParts<Reply>(replies: readonly Reply[]) {
  let offsetMs = 0;
  return replies.map((reply, index) => {
    if (index > 0) offsetMs += randomInt(1500,4001);
    return { ...reply, offsetMs };
  });
}

