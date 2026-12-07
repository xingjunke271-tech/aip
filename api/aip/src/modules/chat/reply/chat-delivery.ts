import type pg from 'pg';
import type { ClientLocale } from '@aip/contracts';
import { randomUUID } from 'node:crypto';
import { OpenAIError } from '../../ai/providers/openai.js';
import { chatVoiceReplyMaxLength,scheduleChatReplyParts } from './chat-prompt.js';
import type { parseChatXmlOutput } from './chat-xml.js';
import { readClientChatSettings } from '../conversation/chat-settings.js';
import { enqueueChatPhoto,saveChatPhotoCard } from '../photos/chat-photos.js';
import { enqueueChatVoice,voiceTicketCost } from '../voice/chat-voices.js';

type ChatDeliveryReply = ReturnType<typeof parseChatXmlOutput>[number] & { quoteId?: string };

/** 在调用方事务中依次保存聊天气泡、媒体卡和自动解锁任务。 */
export async function saveChatBubbles(db:pg.PoolClient,ctx:{
  user:string; character:string; conversation:string; turn:number; language:ClientLocale;
  taskId?:string; roundId?:string|null; firstPart:number; firstId?:string;
},deliveryReplies:ChatDeliveryReply[],base:string,audioDeliveryReady:boolean,voiceReplyRequired:boolean) {
  let photoSaved = false;
  const settings=deliveryReplies.some(reply=>reply.type!=='text') ? await readClientChatSettings(db,ctx.user) : undefined;
  const allowVoice=audioDeliveryReady&&settings?.receiveVoice===true;
  const replies=scheduleChatReplyParts(mergeVoiceReply(deliveryReplies,allowVoice,voiceReplyRequired));
  const mediaTasks: { id:string; scope:'image-edit'|'speech' }[]=[];
  for (const [index, reply] of replies.entries()) {
    const id=index===0 && ctx.firstId ? ctx.firstId : randomUUID();
    if(reply.type==='image'){
      if(photoSaved)continue;
      photoSaved=true;
      const description=(reply.alt??'').slice(0,200);
      await db.query(`insert into chat_messages(id,conversation_id,task_id,turn,part,role,type,text,visible_at,reply_round_id)
        values($1,$2,$3,$4,$5,'assistant','image',$6,$7::timestamptz+$8::int*interval '1 millisecond',$9)`,
      [id,ctx.conversation,ctx.taskId ?? null,ctx.turn,index+ctx.firstPart,description,base,reply.offsetMs,ctx.roundId??null]);
      await saveChatPhotoCard(db,{id,user:ctx.user,character:ctx.character,conversation:ctx.conversation,prompt:reply.prompt});
      if(settings?.autoUnlockImage){
        const requestId=randomUUID();
        const queued=await tryAutoUnlock(db,id,()=>enqueueChatPhoto(db,ctx.user,ctx.character,requestId,{
          selection:{kind:'card',photoId:id},
        }));
        if(queued)mediaTasks.push({id:requestId,scope:'image-edit'});
      }
      continue;
    }
    if(reply.type==='audio'){
      await db.query(`insert into chat_messages(id,conversation_id,task_id,turn,part,role,type,text,visible_at,reply_round_id,reply_language,reply_to_message_id)
        values($1,$2,$3,$4,$5,'assistant','audio',$6,$7::timestamptz+$8::int*interval '1 millisecond',$9,$10,$11)`,
        [id,ctx.conversation,ctx.taskId ?? null,ctx.turn,index+ctx.firstPart,reply.text,base,reply.offsetMs,ctx.roundId??null,ctx.language,reply.quoteId??null]);
      await db.query("insert into chat_voices(id,conversation_id,status,cost) values($1,$2,'locked',$3)",[id,ctx.conversation,voiceTicketCost]);
      if(settings?.autoUnlockVoice){
        const queued=await tryAutoUnlock(db,id,()=>enqueueChatVoice(db,ctx.user,id,ctx.language,true));
        if(queued?.taskId)mediaTasks.push({id:queued.taskId,scope:'speech'});
      }
      continue;
    }
    await db.query(`insert into chat_messages (id,conversation_id,task_id,turn,part,role,text,visible_at,reply_to_message_id,reply_round_id)
      values ($1,$2,$3,$4,$5,'assistant',$6,$7::timestamptz+$8::int*interval '1 millisecond',$9,$10)`,
      [id, ctx.conversation, ctx.taskId ?? null, ctx.turn, index + ctx.firstPart, reply.text, base, reply.offsetMs, reply.quoteId ?? null, ctx.roundId ?? null]);
  }
  return mediaTasks;
}

// 语音回合把台词按原顺序合成一条并保留引用，语音不可交付或文字超长时改用文字。
function mergeVoiceReply(replies: ChatDeliveryReply[], allowVoice: boolean, voiceReplyRequired: boolean) {
  const firstSpoken=replies.findIndex(reply=>reply.type!=='image');
  if(firstSpoken===-1)return replies;
  const dialogue=replies.filter(reply=>reply.type!=='image');
  if(dialogue.some(reply=>reply.fallback)||!voiceReplyRequired&&!dialogue.some(reply=>reply.type==='audio'))return replies;
  const text=dialogue.map(reply=>reply.text.trim()).join('\n');
  const quoteId=dialogue.find(reply=>reply.quoteId)?.quoteId;
  const merged: (typeof dialogue)[number]={type:allowVoice&&text.length<=chatVoiceReplyMaxLength?'audio':'text',text,quoteId};
  return [...replies.slice(0,firstSpoken),merged,...replies.slice(firstSpoken+1).filter(reply=>reply.type==='image')];
}

// 隔离自动解锁失败，原卡片继续交付，预留心动券和任务写入同时撤销。
async function tryAutoUnlock<T>(db:pg.PoolClient,id:string,enqueue:()=>Promise<T>) {
  await db.query('savepoint auto_unlock');
  try {
    return await enqueue();
  } catch(error) {
    await db.query('rollback to savepoint auto_unlock');
    if(!(error instanceof OpenAIError))console.error(JSON.stringify({event:'chat_auto_unlock_failed',id}));
    return undefined;
  } finally {
    await db.query('release savepoint auto_unlock');
  }
}
