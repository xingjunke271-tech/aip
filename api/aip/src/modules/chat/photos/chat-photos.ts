import { characterInteractionSql } from '../../market/market-access.js';
import { randomUUID } from 'node:crypto';
import { activeChatConversationSql } from '../conversation/chat-conversation.js';
import type pg from 'pg';
import type { ClientAlbumPhoto, ClientChatMessage, ClientChatPhotoOffer, ClientChatPhotoSelection, ClientChatPhotoState } from '@aip/contracts';
import mediaTaskTimeoutMinutes from '@aip/contracts/media-task-timeouts.json' with { type: 'json' };
import { z } from 'zod';
import { lockCommerceAccount } from '../../commerce/commerce-account.js';
import { decryptAIKey, encryptAIKey } from '../../ai/channels/ai-credentials.js';
import { imageReferenceUrl } from '../../ai/media/image-reference.js';
import { readGeneratedImage } from '../../ai/media/image-resource.js';
import { estimateMediaDuration, generationEstimateSql } from '../../ai/media/generation-progress.js';
import { readImageSettings,selectMediaModels } from '../../ai/media/image-settings.js';
import { OpenAIError } from '../../ai/providers/openai.js';
import { readAIWaitingCapacity } from '../../ai/tasks/task-capacity.js';
import { completeOwnedAITask, type ClaimedTask } from '../../ai/tasks/task-concurrency.js';
import { createStorageRegistry, readResourceDomain } from '../../file/storage.js';
import { readChatPhotoSettings } from './chat-photo-settings.js';

export const CHAT_PHOTO_CHANNEL='aip:chat:photo';

// 照片变更通知只携带账号、角色和照片标识。
export function chatPhotoChangeKey(userId:string,characterId:string,id:string) {
  return [userId,characterId,id].join(':');
}

const settingsLock = "select pg_advisory_xact_lock_shared(hashtextextended('chat-photo-settings',0))";
const interaction = `c.status='published' and c.published_data is not null and ${characterInteractionSql('$2')}`;
const referenceUuid = (field:'photoReferenceFileId'|'coverFileId') => {
  const value=`c.published_data->>'${field}'`;
  return `case when ${value} ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then (${value})::uuid end`;
};
const explicitReference = referenceUuid('photoReferenceFileId');
const coverReference = referenceUuid('coverFileId');
const referenceJoin = `join uploaded_files f on f.id=(
  select ref.id from uploaded_files ref
  where ref.id in (${explicitReference},${coverReference})
    and ref.status='ready' and ref.deleted_at is null and ref.size between 1 and 2097152
    and ref.mime_type in ('image/png','image/jpeg','image/webp') and ref.provider in ('oss','r2')
  order by (ref.id is distinct from (${explicitReference})),ref.id limit 1
)`;
export const chatPhotoMaterialJoin = "left join uploaded_files photo_file on photo_file.id=p.id and photo_file.object_key=p.object_key and photo_file.status='chat-private'";
export const chatPhotoSizeSql = "case when photo_file.width>0 and photo_file.height>0 then jsonb_build_object('width',photo_file.width,'height',photo_file.height) end";
const chatPhotoGenerationJoin = "left join ai_tasks photo_task on p.status='pending' and photo_task.id=p.task_id";
export const chatPhotoGenerationSql = generationEstimateSql('photo_task');
export const chatPhotoMessageJoin = `left join chat_photos p on m.type='image' and p.id=m.id and p.conversation_id=m.conversation_id
  ${chatPhotoMaterialJoin} ${chatPhotoGenerationJoin}`;
const readMessageSql = `select m.id,m.role,m.type,m.text,to_json(m.visible_at) as "visibleAt",p.status as photo,
  ${chatPhotoSizeSql} as "photoSize",${chatPhotoGenerationSql} as "photoGeneration"
  from chat_photos p join chat_messages m on m.id=p.id and m.conversation_id=p.conversation_id
  ${chatPhotoMaterialJoin} ${chatPhotoGenerationJoin}`;

export const chatPhotoTaskInput = z.object({
  photoId:z.uuid(),selection:z.object({kind:z.enum(['preset','custom','card'])}).passthrough(),version:z.number().int().nonnegative(),
}).passthrough();

// 判断当前角色是否具备可用参考图与图生图通道。
export async function chatPhotoDeliveryReady(db:pg.Pool,character:string) {
  if (!readResourceDomain()) return false;
  const reference=await db.query(`select 1 from characters c ${referenceJoin} where c.id=$1 and c.status='published'`,[character]);
  if (reference.rowCount!==1) return false;
  const settings=await readImageSettings(db,'image-edit');
  return settings.models.some(model=>model.enabled&&model.configured);
}

// 返回正式价格与公开预设说明，预设内部提示词仅在服务端使用。
export async function readPhotoOffer(pool:pg.Pool,user:string,character:string):Promise<ClientChatPhotoOffer|null> {
  const {rows}=await pool.query<{highest:number}>(`select case when c.private_owner_id is not null then 10000 else coalesce(a.highest,0) end as highest from characters c
    left join character_affinities a on a.user_id=$2 and a.character_id=c.id where c.id=$1 and ${interaction}`,[character,user]);
  if(rows.length!==1)return null;
  const {version,cost,presets}=await readChatPhotoSettings(pool);
  const eligible=rows[0]!.highest>=3000;
  return {version,cost,eligible,available:eligible&&await chatPhotoDeliveryReady(pool,character),
    presets:presets.map(({id,name,description})=>({id,name,description}))};
}

// 在回复事务内保存独立的待确认照片卡片。
export async function saveChatPhotoCard(db:pg.PoolClient,input:{
  id:string;user:string;character:string;conversation:string;prompt:string;
}) {
  await db.query(`insert into chat_photos(id,user_id,character_id,conversation_id,status,prompt)
    values($1,$2,$3,$4,'locked',$5)`,[input.id,input.user,input.character,input.conversation,input.prompt]);
}

// 在账户事务内验证报价与照片归属，预留心动券并写入图片队列。
export async function submitChatPhoto(pool:pg.Pool,user:string,character:string,requestId:string,version:number,selection:ClientChatPhotoSelection,privateMode?:boolean) {
  const db=await pool.connect();
  try{
    await db.query('begin');
    await lockCommerceAccount(db,user);
    await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))',[`ai-task:${requestId}`]);
    const prior=await db.query<{photo_id:string|null;matches:boolean}>(`select p.id as photo_id,
      (t.input->'selection'=$4::jsonb and t.input->'version'=to_jsonb($5::int)) as matches
      from ai_tasks t left join chat_photos p on t.input->>'photoId'=p.id::text and p.user_id=$2 and p.character_id=$3
      where t.id=$1`,[requestId,user,character,JSON.stringify(selection),version]);
    if(prior.rowCount){
      const old=prior.rows[0]!;
      if(prior.rowCount!==1||!old.photo_id||!old.matches)throw new OpenAIError('requestConflict',409,'请求已使用');
      const message=(await db.query<ClientChatMessage>(readMessageSql+' where p.id=$1',[old.photo_id])).rows[0]!;
      const actionMessage=(await db.query<ClientChatMessage>(`
        select id,role,type,text,to_json(visible_at) as "visibleAt",true as read
        from chat_messages where task_id=$1 and role='user' and type='photo-action' and part=0
      `,[requestId])).rows[0];
      await db.query('commit');
      return {message,actionMessage,queued:false};
    }
    const queued=await enqueueChatPhoto(db,user,character,requestId,{selection,version,privateMode});
    await db.query('commit');
    return queued;
  }catch(error){await db.query('rollback');throw error;}finally{db.release();}
}

type PhotoDeliveryRequest = { selection: ClientChatPhotoSelection; version: number; privateMode?:boolean }
  | { selection: Extract<ClientChatPhotoSelection,{kind:'card'}>; version?: undefined; privateMode?:undefined };

/** 在已持有账号锁的事务内确认拍摄方案、预留心动券并创建图片任务。 */
export async function enqueueChatPhoto(db:pg.PoolClient,user:string,character:string,requestId:string,request:PhotoDeliveryRequest) {
  const {selection,version,privateMode}=request;
  const automatic=version===undefined;
  await db.query(settingsLock);
  const settings=await readChatPhotoSettings(db);
  if(!automatic&&settings.version!==version)throw new OpenAIError('priceChanged',409,'拍照配置已更新，请重新确认');
  const role=(await db.query<{name:string}>(`select c.published_data->>'name' as name from characters c
    join users u on u.id=$2 and u.status='active' where c.id=$1 and ${interaction}
    and (c.private_owner_id is not null or exists(select 1 from character_affinities a where a.user_id=$2 and a.character_id=c.id and a.highest>=3000))
    for share of c,u`,[character,user])).rows[0];
  if(!role?.name)throw new OpenAIError('photoLocked',403,'拍照尚未解锁');
  if(!readResourceDomain())throw new OpenAIError('photoUnavailable',409,'当前角色暂不可拍照');
  const reference=await db.query<{id:string}>(`select f.id from characters c ${referenceJoin} where c.id=$1 for share of f`,[character]);
  if(reference.rowCount!==1)throw new OpenAIError('photoUnavailable',409,'角色参考图不可用');
  const mediaSettings=await readImageSettings(db,'image-edit');
  let model:typeof mediaSettings.models[number]|undefined;
  try { model=selectMediaModels(mediaSettings.models,undefined,undefined,mediaSettings.runtime)[0]; }
  catch(error){if(!(error instanceof OpenAIError)||error.code!=='AI_SELECTED_MODEL_UNAVAILABLE')throw error;}
  if(!model)throw new OpenAIError('photoUnavailable',503,'图生图模型不可用');

  const pending=await db.query("select 1 from chat_photos where user_id=$1 and character_id=$2 and status='pending' limit 1",[user,character]);
  if(pending.rowCount)throw new OpenAIError('characterPhotoPending',409,'该角色已有照片正在生成');
  const conversation=selection.kind==='card' ? undefined : (await db.query<{id:string;is_private:boolean|null}>(
    `select v.id,v.is_private from chat_conversations v where user_id=$1 and character_id=$2 and ${activeChatConversationSql}`,[user,character])).rows[0];
  if(selection.kind!=='card' && privateMode!==undefined && privateMode!==(conversation?.is_private===true)){
    throw new OpenAIError('requestConflict',409,'会话已切换，请重新确认');
  }
  const conversationId=conversation?.id??randomUUID();
  let id:string=randomUUID();
  let description:string;
  let prompt:string;
  if(selection.kind==='card'){
    const {rows:[card]}=await db.query<{prompt:string;text:string}>(`select p.prompt,m.text from chat_photos p
      join chat_messages m on m.id=p.id and m.conversation_id=p.conversation_id and ($4::boolean or m.visible_at<=statement_timestamp())
      where p.id=$1 and p.user_id=$2 and p.character_id=$3 and p.status in ('locked','failed')`,[selection.photoId,user,character,automatic]);
    if(!card?.prompt)throw new OpenAIError('photoUnavailable',409,'这张照片暂不可解锁');
    id=selection.photoId;
    description=card.text;
    prompt=card.prompt;
  }else if(selection.kind==='preset'){
    const preset=settings.presets.find(item=>item.id===selection.presetId);
    if(!preset)throw new OpenAIError('priceChanged',409,'拍照预设已更新');
    description=preset.description;
    prompt=preset.prompt;
  }else{
    description=selection.description;
    prompt=selection.description;
  }
  await db.query("select pg_advisory_xact_lock(hashtextextended('ai-admission:image-edit',0))");
  if(!(await readAIWaitingCapacity(db,'image-edit')).ordinary)throw new OpenAIError('photoPending',429,'图片队列繁忙');
  const reserved=await db.query('update user_asset_balances set tickets=tickets-$2 where user_id=$1 and tickets>=$2',[user,settings.cost]);
  if(reserved.rowCount!==1)throw new OpenAIError('photoTicketsLow',409,'心动券不足');
  let actionMessage:ClientChatMessage|undefined;
  if(selection.kind==='card'){
    const changed=await db.query(`update chat_photos set status='pending',task_id=$2,cost=$3,finished_at=null,character_name=$4
      where id=$1 and status in ('locked','failed')`,[id,requestId,settings.cost,role.name]);
    if(changed.rowCount!==1)throw new OpenAIError('requestConflict',409,'照片状态已更新');
  }else{
    if(!conversation)await db.query('insert into chat_conversations(id,user_id,character_id,character_name) values($1,$2,$3,$4)',
      [conversationId,user,character,role.name]);
    actionMessage=await recordManualPhoto(db,conversationId,requestId,description);
    await db.query(`insert into chat_photos(id,user_id,character_id,conversation_id,task_id,character_name,status,cost,prompt)
      values($1,$2,$3,$4,$5,$6,'pending',$7,$8)`,[id,user,character,conversationId,requestId,role.name,settings.cost,prompt]);
    await db.query(`insert into chat_messages(id,conversation_id,turn,part,role,type,text,visible_at)
      values($1,$2,0,0,'assistant','image',$3,greatest(clock_timestamp(),$4::timestamptz+interval '1 microsecond'))`,
      [id,conversationId,description,actionMessage.visibleAt]);
    await db.query('update chat_conversations set updated_at=now() where id=$1',[conversationId]);
  }
  const task={selection,version:settings.version,photoId:id,id:requestId,kind:'image-edit',modelId:model.id,expectedModel:model.model,
    imageFileId:reference.rows[0]!.id,prompt};
  const estimate=await estimateMediaDuration(db,'image-edit',model.id,model.model);
  await db.query(`insert into ai_tasks(id,kind,status,input,deadline_at,queue_scope,queue_priority,estimated_duration_ms)
    values($1,'client-photo','queued',$2,now()+$3::int*interval '1 minute','image-edit',10,$4)`,
    [requestId,JSON.stringify(task),mediaTaskTimeoutMinutes['image-edit'],estimate]);
  const message=(await db.query<ClientChatMessage>(readMessageSql+' where p.id=$1',[id])).rows[0]!;
  return {message,actionMessage,queued:true};
}

// 按当前领取任务重新验证角色、账号和已发布的参考图。
async function executionAccess(db:Pick<pg.Pool,'query'>,taskId:string,referenceId:string,lock=false) {
  const {rows}=await db.query<{user_id:string;owner_admin_id:string;id:string;character_id:string}>(`
    select p.user_id,p.id,p.character_id,f.owner_admin_id from chat_photos p
    join users u on u.id=p.user_id and u.status='active'
    join characters c on c.id=p.character_id and c.status='published'
      and ${characterInteractionSql('p.user_id')}
    ${referenceJoin} where p.task_id=$1 and p.status='pending' and f.id=$2 ${lock?'for share of c,u,f':''}`,[taskId,referenceId]);
  if(rows.length!==1)throw new OpenAIError('photoUnavailable',409,'角色或参考图已不可用');
  return rows[0]!;
}

// 从已授权的发布素材取得供应商可访问的参考图片地址。
export async function readChatPhotoReference(pool:pg.Pool,taskId:string,referenceId:string) {
  const row=await executionAccess(pool,taskId,referenceId);
  return imageReferenceUrl(pool,row.owner_admin_id,referenceId);
}

// 在生成中气泡之前保存用户确认的拍摄内容。
async function recordManualPhoto(db:pg.PoolClient,conversationId:string,taskId:string,description:string) {
  const {rows:[message]}=await db.query<ClientChatMessage>(`
    insert into chat_messages(id,conversation_id,task_id,turn,part,role,type,text,visible_at)
    select $1,$2,$3,coalesce((
      select m.turn from chat_messages m where m.conversation_id=$2 and m.part=0
      order by m.turn desc limit 1
    ),0)+1,0,'user','photo-action',$4,clock_timestamp()
    returning id,role,type,text,to_json(visible_at) as "visibleAt",true as read
  `,[randomUUID(),conversationId,taskId,description]);
  return message!;
}

// 原子完成图片任务并保存相册与素材。
export async function completeChatPhoto(pool:pg.Pool,task:ClaimedTask,referenceId:string,source:string,signal:AbortSignal,result:unknown) {
  const {body,type,metadata}=await readGeneratedImage(source,signal);
  const photo=await executionAccess(pool,task.id,referenceId);
  const storage=createStorageRegistry().active;
  const key=`chat/photos/${randomUUID()}.bin`;
  const data=Buffer.from(encryptAIKey(body.toString('base64'),`chat-photo:${photo.id}`),'ascii');
  await storage.put(key,data,'application/octet-stream');
  let db:pg.PoolClient|undefined;
  try{
    signal.throwIfAborted();
    db=await pool.connect();
    await db.query('begin');
    await lockCommerceAccount(db,photo.user_id);
    const {owner_admin_id:owner}=await executionAccess(db,task.id,referenceId,true);
    const finished=await completeOwnedAITask(db,task,result);
    if(!finished)throw new OpenAIError('AI_TASK_TIMEOUT',504,'拍照任务已超时');
    const updated=await db.query(`update chat_photos p set status='ready',finished_at=$2,provider=$3,location=$4,object_key=$5,mime_type=$6,
      prompt=null,character_name=coalesce(p.character_name,(select character_name from chat_conversations where id=p.conversation_id))
      where p.task_id=$1 and p.status='pending'`,[task.id,finished,storage.provider,storage.location,key,type.mime]);
    if(updated.rowCount!==1)throw new Error('Photo settlement conflict');
    await db.query(`insert into uploaded_files
      (id,owner_admin_id,provider,location,object_key,original_name,mime_type,size,status,width,height,tags,created_at)
      values($1,$2,$3,$4,$5,$6,$7,$8,'chat-private',$9,$10,'["聊天生图"]'::jsonb,$11)`,
      [photo.id,owner,storage.provider,storage.location,key,`聊天生图.${type.ext}`,type.mime,body.length,metadata.width,metadata.height,finished]);
    await db.query('commit');
    return chatPhotoChangeKey(photo.user_id,photo.character_id,photo.id);
  }catch(error){
    await db?.query('rollback').catch(()=>undefined);
    const used=await (db??pool).query('select 1 from chat_photos where id=$1 and object_key=$2',[photo.id,key]).catch(()=>null);
    if(used&&!used.rowCount)await storage.remove(key).catch(()=>undefined);
    throw error;
  }finally{db?.release();}
}

// 按账户锁逐个归还已终止任务的预留券，允许失败扫描重试。
export async function refundFailedChatPhotos(pool:pg.Pool) {
  const {rows}=await pool.query<{id:string;user_id:string;character_id:string}>(`select p.id,p.user_id,p.character_id from chat_photos p join ai_tasks t on t.id=p.task_id
    where p.status='pending' and t.status in ('failed','cancelled') order by p.id limit 50`);
  const users=new Set<string>();
  const changes:string[]=[];
  for(const row of rows){
    const db=await pool.connect();
    try{
      await db.query('begin');
      await lockCommerceAccount(db,row.user_id);
      const {rows:[updated]}=await db.query<{cost:number}>(`update chat_photos p set status='failed',finished_at=t.finished_at from ai_tasks t
        where p.id=$1 and p.status='pending' and t.id=p.task_id and t.status in ('failed','cancelled') returning p.cost`,[row.id]);
      if(updated){
        const balance=await db.query('update user_asset_balances set tickets=tickets+$2 where user_id=$1',[row.user_id,updated.cost]);
        if(balance.rowCount!==1)throw new Error('Photo refund balance unavailable');
      }
      await db.query('commit');
      if(updated){
        users.add(row.user_id);
        changes.push(chatPhotoChangeKey(row.user_id,row.character_id,row.id));
      }
    }catch(error){await db.query('rollback');throw error;}finally{db.release();}
  }
  return {users,changes,more:rows.length===50};
}

// 按当前账号和会话查看已加载卡片的最新状态。
export async function readChatPhotoStates(pool:pg.Pool,user:string,character:string,ids:string[]) {
  return (await pool.query<ClientChatPhotoState>(
    `select p.id,p.status,${chatPhotoSizeSql} as "photoSize",${chatPhotoGenerationSql} as "photoGeneration" from chat_photos p
      join chat_messages m on m.id=p.id and m.conversation_id=p.conversation_id
      join chat_conversations v on v.id=p.conversation_id
      ${chatPhotoMaterialJoin} ${chatPhotoGenerationJoin}
      where p.user_id=$1 and p.character_id=$2 and p.id=any($3::uuid[]) and m.visible_at<=statement_timestamp()
        and ${activeChatConversationSql}`,[user,character,ids])).rows;
}

// 游标分页读取当前账号已完成的相册条目。
export async function readClientAlbum(pool:pg.Pool,user:string,character?:string,before?:string) {
  const {rows}=await pool.query<ClientAlbumPhoto>(`select p.id,p.character_id as "characterId",p.character_name as "characterName",
    m.text as description,to_json(p.finished_at) as "finishedAt" from chat_photos p join chat_messages m on m.id=p.id and m.conversation_id=p.conversation_id
    where p.user_id=$1 and p.status='ready' and ($2::uuid is null or p.character_id=$2)
      and ($3::uuid is null or (p.finished_at,p.id)<(select finished_at,id from chat_photos where id=$3 and user_id=$1 and status='ready'))
    order by p.finished_at desc,p.id desc limit 31`,[user,character??null,before??null]);
  const characters=before?undefined:(await pool.query<{id:string;name:string}>(`
    select character_id as id,max(character_name) as name from chat_photos where user_id=$1 and status='ready'
    group by character_id order by max(finished_at) desc limit 100`,[user])).rows;
  return {data:rows.slice(0,30),characters,pagination:{nextCursor:rows.length>30?rows[29]!.id:null}};
}

// 先按账号校验照片归属，再读取并解密原图。
export async function readChatPhotoContent(pool:pg.Pool,storage:ReturnType<typeof createStorageRegistry>,user:string,id:string) {
  const {rows}=await pool.query<StoredChatPhoto>(
    "select id,provider,location,object_key,mime_type from chat_photos where id=$1 and user_id=$2 and status='ready'",[id,user]);
  if(rows.length!==1)return null;
  return readStoredChatPhoto(storage,rows[0]!);
}

type StoredChatPhoto={id:string;provider:string;location:string;object_key:string;mime_type:string};

// 解密入口已经授权并查出的聊天照片，密文不经过 CDN。
export async function readStoredChatPhoto(storage:ReturnType<typeof createStorageRegistry>,photo:StoredChatPhoto) {
  const adapter=storage.adapters.get(photo.provider);
  if(!adapter||adapter.location!==photo.location)throw new Error('Photo storage unavailable');
  const encrypted=adapter.readPrivate?await adapter.readPrivate(photo.object_key):(await adapter.read(photo.object_key)).body;
  if(!encrypted)throw new Error('Photo data unavailable');
  return {body:Buffer.from(decryptAIKey(encrypted.toString('ascii'),`chat-photo:${photo.id}`),'base64'),mime:photo.mime_type};
}
