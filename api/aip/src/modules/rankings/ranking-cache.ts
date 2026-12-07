import type pg from 'pg';

export interface RankingCache {
  /** 读取当前周期短时缓存的排行。 */
  get(key:string):Promise<string|null>;
  /** 将排行快照写入共享缓存并设置过期时间。 */
  put(key:string,value:string):Promise<void>;
}

const aggregateSql=`with scores as (
          select v.character_id,count(distinct v.user_id)::int as score
          from chat_messages m join ai_tasks t on t.id=m.task_id and t.kind='client-chat' and t.status='completed'
          join chat_conversations v on v.id=m.conversation_id
          join users u on u.id=v.user_id and u.status='active'
          join characters c on c.id=v.character_id and c.status='published' and c.published_data is not null and c.private_owner_id is null
          where m.role='assistant' and m.part=1 and m.visible_at<=$2 and ($1::timestamptz is null or m.visible_at>=$1)
            and exists (select 1 from chat_messages input where input.task_id=t.id and input.conversation_id=v.id
              and input.role='user' and input.part=0 and coalesce(input.type,'text') in ('text','audio'))
          group by v.character_id
        )
        select character_id as id,score,rank() over (order by score desc)::int as rank from scores`;

/** 合并同一周期的并发请求，通过数据库事务锁协调各 API 副本的缓存重建。 */
export function createRankingReader(pool:pg.Pool,cache?:RankingCache) {
  const pending=new Map<string,Promise<string>>();
  async function scores(key:string,start:Date|null,now:Date) {
    const aggregate=async(db:Pick<pg.Pool,'query'>)=>JSON.stringify((await db.query(aggregateSql,[start,now])).rows);
    if(!cache)return aggregate(pool);
    let cached:string|null;
    try {cached=await cache.get(key);} catch {return aggregate(pool);}
    if(cached!==null)return cached;
    const db=await pool.connect();
    try {
      await db.query('begin');
      await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
      cached=await cache.get(key).catch(()=>null);
      if(cached===null){
        cached=await aggregate(db);
        await cache.put(key,cached).catch(()=>undefined);
      }
      await db.query('commit');
      return cached;
    } catch(error) {
      await db.query('rollback');
      throw error;
    } finally {db.release();}
  }
  return (period:string,from:string|null,start:Date|null,now:Date)=>{
    const key='aip:ranking:characters:v1:'+period+':'+(from??'all');
    const existing=pending.get(key);
    if(existing)return existing;
    const result=scores(key,start,now).finally(()=>pending.delete(key));
    pending.set(key,result);
    return result;
  };
}
