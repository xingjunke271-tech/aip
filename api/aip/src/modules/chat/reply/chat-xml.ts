import { SaxesParser } from 'saxes';
import { OpenAIError } from '../../ai/providers/openai.js';
import { readAffinityScore, type ChatAffinityScore } from '../relationship/chat-affinity.js';

export type ChatReplyType = 'text' | 'image' | 'audio';
type ChatMediaAccess = {
  canInteract: boolean;
  highestFavorability: number;
  receiveAudio: boolean;
  imageDeliveryReady: boolean;
  audioDeliveryReady: boolean;
};
type ChatXmlSpokenReply = {
  type: 'text' | 'audio';
  text: string;
  fallback?: true;
  mood?: string;
  replyTo?: number;
  preferredName?: string;
  memory?: string;
  memoryDate?: string;
  memoryTime?: string;
  shortMemory?: boolean;
  memoryUntil?: string;
  reminderOnly?: boolean;
  memorySource?: number;
  memoryId?: string;
  forgetMemory?: string;
  rememberAgain?: boolean;
};
type ChatXmlReply = ChatXmlSpokenReply | { type: 'image'; prompt: string; alt?: string };
type ChatXmlNode = { type: ChatReplyType; text: string; attributes: Record<string, string> };

/** 根据服务端确认的互动资格、历史好感度和交付能力决定当轮回复类型。 */
export function resolveChatReplyTypes(media?: ChatMediaAccess): ChatReplyType[] {
  const types: ChatReplyType[] = ['text'];
  if (!media?.canInteract || !(media.highestFavorability >= 30)) return types;
  if (media.imageDeliveryReady) types.push('image');
  if (media.audioDeliveryReady && media.receiveAudio) types.push('audio');
  return types;
}

// 解析图片描述、对话台词及文字或语音的可选字段。
function readChatXmlNode({ type, text, attributes }: ChatXmlNode): ChatXmlReply {
  if (type === 'image') {
    const alt = attributes.alt?.trim();
    return { type, prompt: text, ...(alt ? { alt } : {}) };
  }
  const reply: ChatXmlSpokenReply = { type, text };
  if (type === 'audio' && attributes.mood?.trim()) reply.mood = attributes.mood.trim();
  const target = attributes.replyTo;
  const replyTo = Number(target);
  if (target && /^\d+$/.test(target) && Number.isSafeInteger(replyTo) && replyTo > 0) reply.replyTo = replyTo;
  if (attributes.preferredName?.trim()) reply.preferredName = attributes.preferredName.trim();
  const memory = attributes.memory?.trim();
  if (memory) {
    reply.memory = memory;
    if (attributes.memoryScope === "short") reply.shortMemory = true;
    if (attributes.memoryKind === "reminder") reply.reminderOnly = true;
    if (attributes.memoryUntil) reply.memoryUntil = attributes.memoryUntil.trim();
    const memoryDate = attributes.memoryDate?.trim();
    if (memoryDate) reply.memoryDate = memoryDate;
    const memoryTime = attributes.memoryTime?.trim();
    if (memoryTime) reply.memoryTime = memoryTime;
    if (attributes.memoryId) reply.memoryId = attributes.memoryId;
    if (attributes.rememberAgain === 'true') reply.rememberAgain = true;
  }
  if (attributes.forgetMemory) reply.forgetMemory = attributes.forgetMemory;
  if (attributes.memorySource !== undefined) {
    const source = Number(attributes.memorySource);
    reply.memorySource = /^\d+$/.test(attributes.memorySource) && Number.isSafeInteger(source) && source > 0 ? source : 0;
  }
  return reply;
}

// 清理乱码占位符和控制字符，保留正常文字、标点和表情。
function readableChatText(value: string) {
  const text=value.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\ufffd]/gu,'').trim();
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(text)?text:'';
}

// 从常见 JSON 回复结构提取正文，图片仅使用公开描述。
function chatTextFromJson(value: unknown, depth = 0): string {
  if(depth>=8)return '';
  if(typeof value==='string')return value;
  if(Array.isArray(value))return value.map(item=>chatTextFromJson(item,depth+1)).filter(Boolean).join('\n');
  if(!value||typeof value!=='object')return '';
  const item=value as Record<string,unknown>;
  if(item.type==='image'||item.type==='photo')return typeof item.alt==='string'?item.alt:'';
  for(const field of ['text','content','answer','reply','message','replies','messages','response','result','output_text','alt']){
    const text=chatTextFromJson(item[field],depth+1);
    if(text.trim())return text;
  }
  // 未知包装字段也可包含回复，只恢复正文，不展示生成提示、记忆或模型诊断字段。
  return Object.entries(item).filter(([key,body])=>body!==null && typeof body==='object'
    && !/(?:prompt|instruction|reasoning|thinking|memory|metadata|diagnostic|image|photo|debug|error|usage|config)/i.test(key))
    .map(([,body])=>chatTextFromJson(body,depth+1)).filter(Boolean).join('\n');
}

// 从不完整的标记中恢复正文，图片内部的生成提示词留在服务端。
function chatFallbackText(source: string) {
  if(/^[\[{"]/.test(source)){
    try{return readableChatText(chatTextFromJson(JSON.parse(source)));}catch{
      // 残缺的 JSON 对象可能包含内部生图提示；不能把整段协议文本作为已回复的气泡。
      if(/^\{\s*"|^\[\s*\{/.test(source))return '';
    }
  }
  if(!/<\/?[a-z]/i.test(source))return readableChatText(source);
  const parts:string[]=[];
  let hiddenDepth=0;
  const parser=new SaxesParser({xmlns:false});
  parser.on('error',()=>undefined);
  parser.on('opentag',tag=>{
    if(hiddenDepth){hiddenDepth++;return;}
    if(!/^(image|photo|prompt|think|thinking|reasoning|reasoning_content|memory|metadata|diagnostic|debug)$/i.test(tag.name))return;
    if(/^(image|photo)$/i.test(tag.name)&&tag.attributes.alt?.trim())parts.push(tag.attributes.alt.trim(),'\n');
    hiddenDepth=1;
  });
  parser.on('closetag',tag=>{
    if(hiddenDepth){hiddenDepth--;return;}
    if(/^(text|audio|p|br|div|li)$/i.test(tag.name))parts.push('\n');
  });
  const append=(text:string)=>{if(!hiddenDepth)parts.push(text);};
  parser.on('text',append);
  parser.on('cdata',append);
  parser.write(source).close();
  return readableChatText(parts.join(''));
}

/** 提取可交付的气泡，格式有偏差时尽量恢复公开正文；不要把提示词要求加成拒绝条件。 */
export function parseChatXmlOutput(raw: string, allowedTypes: readonly ChatReplyType[], onScore?: (score: ChatAffinityScore | undefined) => void): ChatXmlReply[] {
  onScore?.(undefined);
  const source = raw.trim();
  const fenced = /^```[^\r\n]*\r?\n([\s\S]*?)```$/i.exec(source);
  const xml = fenced?.[1]?.trim() ?? source;
  const fallback=():ChatXmlReply[]=>{
    const text=chatFallbackText(xml);
    if(text)return [{type:'text',text,fallback:true}];
    throw new OpenAIError('AI_CHAT_OUTPUT_INVALID',502,'AI 回复为空或无法提取可读内容');
  };
  if (!xml.startsWith('<')) return fallback();

  const replies: ChatXmlReply[] = [];
  let valid = true;
  let rootOpened = false;
  let rootClosed = false;
  let ignoredMemoryDepth = 0;
  let current: ChatXmlNode | undefined;
  let score: ChatAffinityScore | undefined;
  const parser = new SaxesParser({ xmlns: false });
  parser.on('error', () => { valid = false; });
  parser.on('doctype', () => { valid = false; });
  parser.on('opentag', ({ name, attributes }) => {
    // 独立的记忆标签不是聊天气泡，忽略其内容并保留同轮正常回复。
    if (ignoredMemoryDepth || (rootOpened && !rootClosed && name === 'memory')) {
      ignoredMemoryDepth++;
      return;
    }
    if (!rootOpened) {
      rootOpened = true;
      if (name !== 'replies') valid = false;
      else score = readAffinityScore(attributes.affinity);
      return;
    }
    if (rootClosed || current || (name !== 'text' && name !== 'image' && name !== 'audio')) {
      valid = false;
      return;
    }
    current = { type: name, text: '', attributes };
  });
  const appendText = (text: string) => {
    if (ignoredMemoryDepth) return;
    if (current) current.text += text;
    else if (text.trim()) valid = false;
  };
  parser.on('text', appendText);
  parser.on('cdata', appendText);
  parser.on('closetag', ({ name }) => {
    if (ignoredMemoryDepth) {
      ignoredMemoryDepth--;
      return;
    }
    if (current && name === current.type) {
      const text=readableChatText(current.text);
      if (text) replies.push(readChatXmlNode({...current,text}));
      current = undefined;
    } else if (name === 'replies') rootClosed = true;
  });
  parser.write(xml).close();
  if (!valid || !rootClosed) return fallback();

  const deliverable = replies.flatMap((reply): ChatXmlReply[] => {
    if (allowedTypes.includes(reply.type)) return [reply];
    if (reply.type === 'audio' && allowedTypes.includes('text')) return [{ ...reply, type: 'text' }];
    return [];
  });
  if (deliverable.length) {
    onScore?.(score);
    return deliverable;
  }
  return fallback();
}
