import type pg from 'pg';
import { resolveChatReplyTypes } from './chat-xml.js';
import { readClientChatSettings } from '../conversation/chat-settings.js';
import { chatPhotoDeliveryReady } from '../photos/chat-photos.js';
import { chatVoiceDeliveryReady } from '../voice/chat-voices.js';

/** 根据会话模式、互动进度、账号设置和模型可用性读取普通及主动消息可用的气泡类型。 */
export async function readChatReplyTypes(pool:pg.Pool,user:string,character:string,highest:number,privateMode:boolean) {
  const receiveAudio=!privateMode&&highest>=30&&(await readClientChatSettings(pool,user).catch(()=>undefined))?.receiveVoice===true;
  const [imageDeliveryReady,audioDeliveryReady]=await Promise.all([
    highest>=30&&chatPhotoDeliveryReady(pool,character).catch(()=>false),
    receiveAudio&&chatVoiceDeliveryReady(pool,user,character).catch(()=>false),
  ]);
  return resolveChatReplyTypes({canInteract:true,highestFavorability:highest,receiveAudio,imageDeliveryReady,audioDeliveryReady});
}
