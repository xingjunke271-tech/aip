import type { ClientRankedUser, ClientRankingPeriod, ClientRankings, PublicCharacter } from '@aip/contracts';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { createRankingReader,type RankingCache } from './ranking-cache.js';
import { characterInteractionSql } from '../market/market-access.js';
import { z } from 'zod';
import { clientError } from '../../locales/client-errors.js';
import { publishedCharacterCoverUrl,publishedCoverFileSql,publishedCoverJoin,type PublishedCoverFile } from '../character/character-publication.js';
import type { createStorageRegistry } from '../file/storage.js';
import { readClientAccount } from '../user-management/client-auth.routes.js';

const querySchema=z.object({
  board:z.enum(['characters','users']).default('characters'),
  period:z.enum(['day','week','month','all']).default('all'),
  page:z.coerce.number().int().min(1).max(10000).default(1),
  language:z.enum(['zh-CN','zh-TW','en','ja','ko']).default('zh-CN'),
}).strict();
const avatarParams=z.object({id:z.uuid()});
const avatarFile=/^avatars\/[\da-f-]{36}\/[\da-f-]{36}\.(jpg|png|webp)$/;
const avatarTypes={jpg:'image/jpeg',png:'image/png',webp:'image/webp'};
const pageSize=24;
const beijingDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',dateStyle:'short'});

// 将北京自然日、周一和月初转换为同一查询时点的统计窗口。
function rankingWindow(period:ClientRankingPeriod) {
  const now=new Date();
  const through=beijingDate.format(now);
  if(period==='all')return {from:null,through,start:null,now};
  const day=new Date(through+'T00:00:00Z');
  if(period==='week')day.setUTCDate(day.getUTCDate()-((day.getUTCDay()+6)%7));
  else if(period==='month')day.setUTCDate(1);
  const from=day.toISOString().slice(0,10);
  return {from,through,start:new Date(from+'T00:00:00+08:00'),now};
}

// 名次在分页前计算，稳定的次级排序不会打破同分并列。
function nextPage(page:number,length:number) {
  return page<10000 && length>pageSize ? page+1 : null;
}

/** 注册排行查询、本人攻略成绩及上榜用户头像接口。 */
export function registerClientRankings(app:FastifyInstance,pool:pg.Pool,storage:ReturnType<typeof createStorageRegistry>,resourceDomain:string,cache?:RankingCache) {
  const readScores=createRankingReader(pool,cache);
  app.addHook('onRequest',async(_request,reply)=>{reply.header('Cache-Control','private, no-store');});

  app.get('/',async(request,reply)=>{
    const input=querySchema.safeParse(request.query);
    if(!input.success)return reply.code(400).send(clientError(request,'invalidRequest'));
    const {board,period,page,language}=input.data;
    const {from,through,start,now}=rankingWindow(period);
    const offset=(page-1)*pageSize;
    if(board==='characters'){
      const queryStart=performance.now();
      const [scores,account]=await Promise.all([readScores(period,from,start,now),readClientAccount(pool,request)]);
      const {rows}=await pool.query<Omit<PublicCharacter,'coverUrl'> & {rank:number;score:number;cover:PublishedCoverFile|null}>(`
        select r.rank,r.score,c.id,c.published_data->>'name' as name,c.published_data->>'gender' as gender,
          c.published_data->'age' as age,c.published_data->>'countryRegion' as "countryRegion",
          coalesce(nullif(c.published_data->'translations'->'locales'->($2::text)->>'occupation',''),c.published_data->>'occupation','') as occupation,
          coalesce(nullif(c.published_data->'translations'->'locales'->($2::text)->>'signature',''),c.published_data->>'signature','') as signature,
          ${publishedCoverFileSql} as cover,exists(select 1 from character_favorites f where f.user_id=$3 and f.character_id=c.id) as favorited,
          ${characterInteractionSql('$3::uuid')} as "canChat"
        from jsonb_to_recordset($1::jsonb) r(id uuid,rank int,score int) join characters c on c.id=r.id ${publishedCoverJoin}
        where c.status='published' and c.published_data is not null and c.private_owner_id is null
        order by r.rank,c.id limit $4 offset $5
      `,[scores,language,account?.id??null,pageSize+1,offset]);
      reply.header('Server-Timing','rankings-db;dur='+Math.round(performance.now()-queryStart));
      return {board,from,through,pagination:{nextPage:nextPage(page,rows.length)},
        data:rows.slice(0,pageSize).map(({rank,score,cover,...character})=>({rank,score,character:{
          ...character,coverUrl:publishedCharacterCoverUrl(character.id,cover,storage,resourceDomain),
        }}))} satisfies ClientRankings;
    }

    const account=await readClientAccount(pool,request);
    const {rows:[result]}=await pool.query<{data:ClientRankedUser[];mine:Extract<ClientRankings,{board:'users'}>['mine']}>(`
      with scores as (
        select a.user_id,count(distinct a.character_id)::int as score from character_affinities a
        join users u on u.id=a.user_id and u.status='active'
        where a.highest>=10000 and ($1::timestamptz is null or a.completed_at>=$1)
          and (a.completed_at is null or a.completed_at<=$2)
        group by a.user_id
      ), ranked as (
        select s.user_id,s.score,rank() over (order by s.score desc)::int as rank
        from scores s
      ), page as (
        select r.user_id as id,r.score,r.rank,p.nickname as name,
          case when p.avatar_path is not null then '/api/v1/rankings/users/'||r.user_id||'/avatar' end as "avatarUrl"
        from ranked r left join user_profiles p on p.user_id=r.user_id
        order by r.rank,r.user_id limit $4 offset $5
      )
      select coalesce((select jsonb_agg(to_jsonb(page) order by rank,id) from page),'[]'::jsonb) as data,
        case when $3::uuid is not null then jsonb_build_object(
          'score',coalesce((select score from scores where user_id=$3),0),
          'rank',(select rank from ranked where user_id=$3)
        ) end as mine
    `,[start,now,account?.id??null,pageSize+1,offset]);
    return {board,from,through,pagination:{nextPage:nextPage(page,result!.data.length)},data:result!.data.slice(0,pageSize),
      mine:result!.mine} satisfies ClientRankings;
  });

  app.get('/users/:id/avatar',async(request,reply)=>{
    const id=avatarParams.safeParse(request.params);
    if(!id.success)return reply.code(404).send();
    const {rows:[profile]}=await pool.query<{avatar_path:string|null;avatar_provider:string|null;avatar_location:string|null}>(`
      select p.avatar_path,p.avatar_provider,p.avatar_location from user_profiles p
      join users u on u.id=p.user_id and u.status='active'
      where p.user_id=$1
        and exists(select 1 from character_affinities a where a.user_id=u.id and a.highest>=10000
          and (a.completed_at is null or a.completed_at<=statement_timestamp()))
    `,[id.data.id]);
    const key=profile?.avatar_path;
    if(!key||!avatarFile.test(key)||!key.startsWith('avatars/'+id.data.id+'/'))return reply.code(404).send();
    const adapter=storage.adapters.get(profile.avatar_provider??'');
    if(!adapter||adapter.location!==profile.avatar_location)return reply.code(404).send();
    try{
      const body=adapter.readPrivate ? await adapter.readPrivate(key) : (await adapter.read(key)).body;
      if(!body)return reply.code(404).send();
      const extension=key.split('.').at(-1) as keyof typeof avatarTypes;
      return reply.header('X-Content-Type-Options','nosniff').type(avatarTypes[extension]).send(body);
    }catch{return reply.code(404).send();}
  });
}
