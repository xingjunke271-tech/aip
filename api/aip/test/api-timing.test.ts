import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { test } from 'node:test';
import { buildApp } from '../src/app.js';

const sampleCount = 30;
const p95BudgetMs = 100;

for (const url of ['/api/health', '/api/ready', '/api/v1/characters']) {
  test(`${url} completes in-process requests within the P95 time budget`, async (t) => {
    const app = buildApp({
      webOrigin: 'http://localhost:5173',
      check: async () => ({ postgres: true, redis: true }),
    });
    try {
      await app.ready();
      // 预热排除应用启动与首个请求的初始化耗时。
      for (let index = 0; index < 5; index += 1) {
        assert.equal((await app.inject(url)).statusCode, 200);
      }
      const elapsed: number[] = [];
      for (let index = 0; index < sampleCount; index += 1) {
        const started = performance.now();
        const response = await app.inject(url);
        elapsed.push(performance.now() - started);
        assert.equal(response.statusCode, 200);
      }
      elapsed.sort((left, right) => left - right);
      const p50 = elapsed[Math.ceil(sampleCount * 0.5) - 1]!;
      const p95 = elapsed[Math.ceil(sampleCount * 0.95) - 1]!;
      t.diagnostic(`samples=${sampleCount} P50=${p50.toFixed(2)}ms P95=${p95.toFixed(2)}ms budget=${p95BudgetMs}ms`);
      assert.ok(p95 < p95BudgetMs, `${url}: P95 ${p95.toFixed(2)}ms exceeds ${p95BudgetMs}ms`);
    } finally {
      await app.close();
    }
  });
}

test('角色榜两个 API 实例并发刷新仍只聚合一次，命中后重新读取公开资料',async t=>{
  const scores=[{id:'05ec9010-bce0-4f82-8e79-461726f178a3',rank:1,score:9}];
  const snapshots=new Map<string,string>();
  const cache={
    // 模拟跨副本共享的短时快照。
    async get(key:string){return snapshots.get(key)??null;},
    // 保存排行，不缓存用户和角色资料。
    async put(key:string,value:string){snapshots.set(key,value);},
  };
  let aggregates=0,details=0,published=true;
  let lockTail=Promise.resolve();
  const pool={
    // 隔离请求级角色状态查询。
    async query(sql:string,args:unknown[]){
      assert.match(sql,/jsonb_to_recordset/);
      assert.match(sql,/where c.status='published'.*private_owner_id is null/);
      assert.deepEqual(JSON.parse(String(args[0])),scores);
      details++;
      return {rows:published?[{...scores[0],cover:null,name:'角色',favorited:false,canChat:true}]:[]};
    },
    // 隔离刷新事务，模拟多个副本争用同一数据库锁。
    async connect(){
      let unlock:(()=>void)|undefined;
      return {
        async query(sql:string){
          if(sql==='begin')return {};
          if(sql.includes('pg_advisory_xact_lock')){
            const previous=lockTail;
            lockTail=new Promise<void>(resolve=>{unlock=resolve;});
            await previous;
            return {};
          }
          if(sql==='commit'||sql==='rollback'){unlock?.();return {};}
          assert.match(sql,/count\(distinct v.user_id\)/);
          aggregates++;
          return {rows:scores};
        },
        release(){},
      };
    },
  };
  const apps=Array.from({length:2},()=>buildApp({pool:pool as unknown as import('pg').Pool,
    clientJwtKey:new Uint8Array(32),clientAuthRateLimit:async()=>true,rankingCache:cache,check:async()=>({postgres:true,redis:true})}));
  try{
    await Promise.all(apps.map(app=>app.ready()));
    for(const phase of ['cold','warm']){
      const times=await Promise.all(Array.from({length:100},async(_,i)=>{
        const start=performance.now();
        const response=await apps[i%2]!.inject('/api/v1/rankings?period=all');
        assert.equal(response.statusCode,200,response.body);
        assert.equal(response.json().data.length,published?1:0);
        return performance.now()-start;
      }));
      times.sort((a,b)=>a-b);
      assert.equal(aggregates,1);
      t.diagnostic(phase+' 100 concurrent requests, P95='+times[94]!.toFixed(2)+'ms');
      published=false;
    }
    assert.equal(details,200);
  }finally{await Promise.all(apps.map(app=>app.close()));}
});
