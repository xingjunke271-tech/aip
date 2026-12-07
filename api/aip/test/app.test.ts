import assert from 'node:assert/strict';
import { createHash, randomUUID, scryptSync } from 'node:crypto';
import { test } from 'node:test';
import { decodeJwt, SignJWT } from 'jose';
import { signClientJwt } from '../src/modules/user-management/client-jwt.js';
import { buildApp } from '../src/app.js';
import Fastify from 'fastify';
import type pg from 'pg';
import { registerAIRoutes } from '../src/modules/ai/ai.routes.js';
import { encryptAIKey } from '../src/modules/ai/channels/ai-credentials.js';
import { chatTaskMetrics } from '../src/modules/chat/reply/chat-task-metrics.js';
import multipart from '@fastify/multipart';
import { registerFileRoutes } from '../src/modules/file/file.routes.js';
import { registerBalanceRoutes, queryProviderBalance } from '../src/modules/ai/channels/ai-balances.js';
import { registerFRWINotifications } from '../src/modules/ai/media/frwi-notifications.js';
import { registerClientProfile } from '../src/modules/user-management/client-profile.routes.js';
import { registerDiscovery } from '../src/modules/character/discovery.routes.js';
import { registerClientChat } from '../src/modules/chat/conversation/client-chat.routes.js';
import type { ObjectStorage } from '../src/modules/file/storage.js';
import type { UserFeedback } from '@aip/contracts';

const testClientJwtKey = new Uint8Array(32).fill(7);

test('client language changes persist before the account notification is sent',async()=>{
  const userId=randomUUID();
  let language='zh-CN';
  let version=3;
  let committed=false;
  const notifications:string[]=[];
  const db={
    // 模拟语言偏好写入、账号版本更新和账号读取。
    async query(text:string,values:unknown[]=[]){
      const sql=text.trim();
      if(sql.includes('from user_sessions'))return {rows:[{id:userId,language,languageRevision:version}]};
      if(sql.startsWith('update user_preferences')){
        assert.deepEqual(values,[userId,'ja']);
        language=String(values[1]);
        return {rowCount:1};
      }
      if(sql.startsWith('update users set version='))return {rows:[{version:++version}]};
      if(sql==='commit')committed=true;
      else assert.match(sql,/^(begin|rollback|select pg_advisory_xact_lock)/);
      return {rows:[]};
    },
    // 提供隔离的事务客户端。
    async connect(){return db;},
    // 结束模拟事务客户端。
    release(){},
  };
  const app=buildApp({pool:db as unknown as pg.Pool,webOrigin:'http://localhost:3002',clientJwtKey:testClientJwtKey,
    clientAuthRateLimit:async()=>true,check:async()=>({postgres:true,redis:true}),
    notifyClientAccount(id){assert.equal(committed,true);notifications.push(id);},
  });
  const headers={cookie:'aip_client_session='+'a'.repeat(64)};
  try {
    const invalid=await app.inject({method:'POST',url:'/api/v1/auth/language',headers,payload:{language:'fr'}});
    assert.equal(invalid.statusCode,400);
    assert.deepEqual(notifications,[]);
    const response=await app.inject({method:'POST',url:'/api/v1/auth/language',headers,payload:{language:'ja'}});
    assert.equal(response.statusCode,200,response.body);
    assert.deepEqual(response.json(),{data:{language:'ja',languageRevision:4}});
    assert.deepEqual(notifications,[userId]);
    const secondDevice=await app.inject({url:'/api/v1/auth/me',headers});
    assert.equal(secondDevice.json().data.language,'ja');
    assert.equal(secondDevice.json().data.languageRevision,4);
  } finally {await app.close();}
});

test('gifts still send at the affection cap and count toward the daily limit', async () => {
  const user = randomUUID();
  const characterId = randomUUID();
  const conversationId = randomUUID();
  const gift = { id:'coffee',kind:'gift',name:'暖心咖啡',icon:'☕',price:20,growth:5 };
  const balance = { gifted:0,paid:60,withdrawable:0,tickets:0 };
  const events:number[] = [];
  let stock = 1;
  let affection = 9800;
  let messageCount = 0;
  const receipts = new Map<unknown,unknown>();
  const db = {
    // 模拟送礼事务中的资产、好感度、聊天消息和操作回执。
    async query(text:string, values:unknown[] = []) {
      const sql = text.trim();
      if (sql.includes('from user_sessions') || sql.startsWith('select id from users')) return {rows:[{id:user}]};
      if (sql.startsWith('select input=')) {
        return {rows:receipts.has(values[1]) ? [{matches:true,result:receipts.get(values[1])}] : []};
      }
      if (sql.startsWith('select gifted,')) return {rows:[{...balance}]};
      if (sql.includes('from asset_catalog')) return {rows:[gift]};
      if (sql.includes('from user_gift_inventory')) return {rows:[{gift_id:gift.id,quantity:stock}]};
      if (sql.startsWith('select private_owner_id,')) return {rows:[{private_owner_id:null,name:'小林'}]};
      if (sql.includes('left join character_affinities')) {
        return {rows:[{value:affection,highest:affection,timezone:'Asia/Shanghai',now:new Date()}]};
      }
      if (sql.includes('select count(*)::int as count from character_affinity_events')) return {rows:[{count:events.length}]};
      if (sql.startsWith('select v.id,v.is_private')) return {rows:[{id:conversationId,is_private:false}]};
      if (sql.startsWith('select turn from chat_messages')) return {rows:[{turn:messageCount}]};
      if (sql.startsWith('insert into chat_messages')) {
        assert.equal(values[4],'gift');
        messageCount++;
        return {rows:[{visibleAt:new Date().toISOString()}]};
      }
      if (sql.startsWith('update user_gift_inventory')) stock--;
      else if (sql.startsWith('update character_affinities')) affection=Number(values[2]);
      else if (sql.startsWith('insert into character_affinity_events')) events.push(Number(values[5]));
      else if (sql.startsWith('update user_asset_balances')) balance.paid=Number(values[2]);
      else if (sql.startsWith('insert into user_asset_operations')) receipts.set(values[1],JSON.parse(String(values[4])));
      else assert.match(sql,/^(?:begin|commit|rollback|select pg_advisory_xact_lock|update chat_conversations)/);
      return {rows:[],rowCount:1};
    },
    // 提供隔离的事务客户端。
    async connect() { return db; },
    // 结束模拟事务客户端。
    release() {},
  };
  const app = buildApp({pool:db as unknown as pg.Pool,webOrigin:'http://localhost:3002',clientJwtKey:testClientJwtKey,
    clientAuthRateLimit:async()=>true,check:async()=>({postgres:true,redis:true})});
  const send = (kind:'send'|'buy-send',requestId=randomUUID()) => app.inject({
    method:'POST',url:'/api/v1/assets/operations',headers:{cookie:'aip_client_session='+'a'.repeat(64)},
    payload:{requestId,operation:{kind,characterId,giftId:gift.id,...(kind==='buy-send'?{price:gift.price}:{})}},
  });
  try {
    const first = await send('send');
    assert.equal(first.statusCode,200,first.body);
    assert.equal(first.json().data.affinity.current,100);
    assert.equal(stock,0);
    const requestId = randomUUID();
    const second = await send('buy-send',requestId);
    assert.equal(second.statusCode,200,second.body);
    assert.equal(second.json().data.affinity.current,100);
    assert.deepEqual((await send('buy-send',requestId)).json(),second.json());
    const third = await send('buy-send');
    assert.equal(third.statusCode,409,third.body);
    assert.equal(third.json().error.code,'giftDailyLimit');
    assert.deepEqual(events,[200,0]);
    assert.equal(balance.paid,40);
    assert.equal(messageCount,2);
    for (const [operation,code] of [
      [{kind:'buy',giftId:gift.id,quantity:1,price:gift.price+1},'priceChanged'],
      [{kind:'buy-chat',stars:100},'balanceLow'],
    ] as const) {
      const response=await app.inject({method:'POST',url:'/api/v1/assets/operations',
        headers:{cookie:'aip_client_session='+'a'.repeat(64),language:'en'},payload:{requestId:randomUUID(),operation}});
      assert.equal(response.statusCode,409);
      assert.equal(response.json().error.code,code);
      assert.ok(response.json().requestId);
    }
  } finally { await app.close(); }
});

test('profile saves gender with avatar support and preserves gender on older requests', async () => {
  const id = '22700668-d521-41a9-ad4c-226f2ff81fab';
  let gender = '男';
  let saves = 0;
  let uploads = 0;
  const db = {
    // 模拟账号鉴权、资料事务和保存后返回的性别。
    async query(sql: string, values: unknown[] = []) {
      if (sql.includes('from user_sessions')) return { rows: [{ id, gender }] };
      if (sql.includes('update user_profiles')) {
        assert.equal(values[0], id);
        assert.match(sql, /gender=coalesce\(\$6,p\.gender\)/);
        if (values[5] !== null) gender = String(values[5]);
        saves++;
        return { rowCount: 1, rows: [{ nickname: values[1], gender, avatarUrl: null }] };
      }
      assert.match(sql, /^(begin|commit|rollback|select (pg_advisory_xact_lock|avatar_path)|update users)/);
      return { rowCount: 1, rows: [] };
    },
    // 返回隔离的事务客户端。
    async connect() { return db; },
    // 释放事务替身。
    release() {},
  };
  const storage: ObjectStorage = {
    provider: 'local', location: 'test-storage',
    // 检查实际接收的图片类型，避免写入磁盘。
    async put(_key, _body, mime) { assert.equal(mime, 'image/png'); uploads++; },
    // 保留存储替身的清理方法。
    async remove() {},
    // 本接口用例无需读取对象。
    async read() { return {}; },
  };
  const app = Fastify();
  registerClientProfile(app, db as unknown as pg.Pool, { active: storage, adapters: new Map([['local',storage]]) }, async () => true);
  const submit = async (value?: string, withAvatar = false) => {
    const form = new FormData();
    form.set('nickname', '小林');
    if (value !== undefined) form.set('gender', value);
    if (withAvatar) {
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ5kAAAAASUVORK5CYII=', 'base64');
      form.set('avatar', new Blob([png], { type: 'image/png' }), 'avatar.png');
    }
    const request = new Request('http://localhost/', { method: 'POST', body: form });
    return app.inject({ method:'POST', url:'/', payload:Buffer.from(await request.arrayBuffer()),
      headers:{ 'content-type':request.headers.get('content-type')!, cookie:'aip_client_session='+'a'.repeat(64) } });
  };
  try {
    assert.equal((await submit('invalid')).statusCode, 400);
    assert.equal(saves, 0);
    const updated = await submit('女', true);
    assert.equal(updated.statusCode, 200, updated.body);
    assert.equal(updated.json().data.gender, '女');
    assert.equal(uploads, 1);
    const older = await submit();
    assert.equal(older.statusCode, 200, older.body);
    assert.equal(older.json().data.gender, '女');
    assert.equal(saves, 2);
  } finally { await app.close(); }
});

test('admin asset catalog requires write permission and rejects edits based on a stale version', async () => {
  const actorId = '574af6ef-d162-4c34-a07b-c277c16383bd';
  const roleId = 'a231ecfb-37f0-410f-8ec4-be89146e1291';
  const audit: unknown[][] = [];
  let permissions = ['asset.read'];
  let version = 1;
  let price = 20;
  const db = {
    // 模拟会话鉴权、目录版本检查和审计写入。
    async query(sql: string, values: unknown[] = []) {
      if (sql.includes('from admin_sessions')) return { rows: [{ id: actorId, role_ids: [roleId] }] };
      if (sql.includes('from admin_users')) return { rows: [{ role_ids: [roleId] }] };
      if (sql.includes('from admin_roles')) return { rows: [{ code: 'operations', permissions }] };
      if (sql.startsWith('select id,kind,name')) return { rows: [{ id: 'coffee', price, version }] };
      if (sql.includes('update asset_catalog')) {
        if (values[8] !== version) return { rowCount: 0 };
        assert.equal(values[0], 'coffee');
        assert.equal(values[1], 'gift');
        price = Number(values[4]);
        version++;
        return { rowCount: 1 };
      }
      if (sql.startsWith('insert into admin_audit_logs')) audit.push(values);
      else assert.match(sql, /^(?:begin|commit|rollback|select pg_advisory_xact_lock)/);
      return { rows: [] };
    },
    // 提供事务客户端替身。
    async connect() { return db; },
    // 释放事务客户端替身。
    release() {},
  };
  const app = buildApp({
    pool: db as unknown as pg.Pool, webOrigin: 'http://localhost:3002',
    check: async () => ({ postgres: true, redis: true }),
  });
  const headers = { cookie: 'aip_admin_session='+'a'.repeat(64) };
  const url = '/api/admin/v1/assets/catalog';
  const payload = { id: 'coffee', version: 1, name: '暖心咖啡', icon: '☕', price: 25, growth: 2, sortOrder: 10, enabled: true };
  try {
    assert.equal((await app.inject(url)).statusCode, 401);
    assert.equal((await app.inject({ url, headers })).json().data[0].price, 20);
    assert.equal((await app.inject({ method: 'POST', url, headers, payload })).statusCode, 403);
    assert.equal((await app.inject({ url: '/api/admin/v1/affinity/events', headers })).statusCode, 403);
    permissions = [...permissions, 'asset.write', 'affinity.read'];
    assert.equal((await app.inject({ method: 'POST', url, headers, payload: { ...payload, growth: 101 } })).statusCode, 400);
    assert.equal((await app.inject({ url: '/api/admin/v1/affinity/events?userId=invalid', headers })).statusCode, 400);
    assert.equal((await app.inject({ method: 'POST', url, headers, payload })).statusCode, 200);
    assert.equal((await app.inject({ method: 'POST', url, headers, payload })).statusCode, 409);
    assert.deepEqual((await app.inject({ url, headers })).json().data, [{ id: 'coffee', price: 25, version: 2 }]);
    assert.deepEqual(audit, [[actorId, 'asset.catalog.update', 'coffee']]);
  } finally { await app.close(); }
});

test('commerce separates client orders from admin access and only accepts catalogue quotes', async () => {
  const id = '4529b736-c76c-46ff-9c49-5f0446aa5ec2';
  const pool = {
    // 以模拟会话验证交易入口，非法购买不能开始资产事务。
    async query(sql: string) {
      assert.match(sql, /from user_sessions/);
      return { rows: [{ id }] };
    },
  } as unknown as pg.Pool;
  const app=buildApp({pool,webOrigin:'http://localhost:3002',clientJwtKey:testClientJwtKey,clientAuthRateLimit:async()=>true,
    check:async()=>({postgres:true,redis:true})});
  try {
    const headers={cookie:'aip_client_session='+'a'.repeat(64)};
    const url='/api/v1/commerce/checkout';
    const payload={requestId:id,offerId:'plus-1',version:1};
    assert.equal((await app.inject({method:'POST',url,payload})).statusCode,401);
    assert.equal((await app.inject({method:'POST',url,headers:{...headers,'sec-fetch-site':'cross-site'},payload})).statusCode,403);
    assert.equal((await app.inject({method:'POST',url,headers,payload:{...payload,priceCents:1}})).statusCode,400);
    assert.equal((await app.inject({method:'POST',url,headers,payload:{...payload,offerId:'plus-9'}})).statusCode,400);
    assert.equal((await app.inject({url:'/api/admin/v1/commerce/orders',headers})).statusCode,401);
  } finally { await app.close(); }
});

test('admin grants credit and membership once, with audited orders and private operator notes', async () => {
  const userId=randomUUID();
  const actorId=randomUUID();
  const roleId=randomUUID();
  const headers={cookie:'aip_admin_session='+'a'.repeat(64)};
  const url=`/api/admin/v1/users/${userId}/commerce-grants`;
  const recharge={requestId:randomUUID(),kind:'recharge',stars:150,reason:'入账测试'};
  const membership={requestId:randomUUID(),kind:'membership',tier:'plusx5',months:3,reason:'会员测试'};
  let permissions=['user.write','commerce.orders'];
  let executionPermissions:string[]|undefined;
  let active=true;
  let credited=0;
  let terms=0;
  let inside=false;
  const audit:unknown[][]=[];
  const notifications:string[]=[];
  const orders=new Map<string,Record<string,unknown>>();
  const db={
    // 隔离会话和订单存储，检查发放、审计以及事务提交后的实时通知。
    async query(sql:string,args:unknown[]=[]){
      const text=sql.trim();
      if(text.includes('from admin_sessions'))return {rows:[{id:actorId,role_ids:[roleId]}]};
      if(text.includes('select role_ids from admin_users'))return {rows:[{role_ids:[roleId]}]};
      if(text.includes('from admin_roles'))return {rows:[{code:'operations',permissions:inside?(executionPermissions??permissions):permissions}]};
      if(text==='begin'){inside=true;return {rows:[]};}
      if(text==='commit'||text==='rollback'){inside=false;return {rows:[]};}
      if(text.includes('pg_advisory_xact_lock')){
        if(args.length) assert.deepEqual(args,['user:'+userId]);
        return {rows:[]};
      }
      if(text.includes('o.request_id=$2'))return {rows:[orders.get(String(args[1]))].filter(Boolean)};
      if(text.includes("status='active' for share"))return {rows:active?[{id:userId}]:[],rowCount:active?1:0};
      if(text.startsWith('update user_asset_balances')){
        assert.ok(inside);
        assert.doesNotMatch(text,/withdrawable|gifted/);
        assert.equal(args[0],userId);
        credited+=Number(args[1]);
        return {rowCount:1,rows:[]};
      }
      if(text.includes('from membership_packages'))return {rows:[{months:3,plusPriceCents:9900,plusx5PriceCents:29900,enabled:true,version:2}]};
      if(text.includes('from membership_benefits'))return {rows:[{dailyChats:50,version:1}]};
      if(text.startsWith('with term_window')){
        assert.ok(inside);
        assert.match(text,/max\(end_at\)/);
        assert.deepEqual(args.slice(2),['plusx5',3,250,10]);
        terms++;
        return {rows:[{tier:args[2],months:args[3],dailyChats:args[4],checkInTickets:args[5]}]};
      }
      if(text.startsWith('insert into commerce_orders')){
        assert.ok(inside);
        assert.match(text,/o\.quote-'adminGrant' as quote/);
        const {adminGrant,...quote}=JSON.parse(String(args[4]));
        const order={id:args[0],kind:args[3],payment:args[6],quote,term:args[5]?JSON.parse(String(args[5])):null};
        orders.set(String(args[2]),{...order,adminGrant});
        return {rows:[order]};
      }
      if(text.startsWith('insert into admin_audit_logs')){assert.ok(inside);audit.push(args);return {rows:[]};}
      if(text.includes('from user_sessions'))return {rows:[{id:userId}]};
      if(text.includes('from commerce_orders o where o.user_id=$1')){
        assert.match(text,/o\.quote-'adminGrant' as quote/);
        return {rows:[...orders.values()].map(({adminGrant,...order})=>order)};
      }
      if(text.includes('where o.id=$1')){
        assert.match(text,/adminGrant'->>'reason' as reason/);
        return {rows:[{id:args[0],reason:recharge.reason,operator:'客服主管'}]};
      }
      throw new Error('Unexpected database query');
    },
    // 返回隔离的事务客户端。
    async connect(){return db;},
    // 释放模拟客户端。
    release(){},
  };
  const app=buildApp({pool:db as unknown as pg.Pool,webOrigin:'http://localhost:3002',clientJwtKey:testClientJwtKey,
    clientAuthRateLimit:async()=>true,check:async()=>({postgres:true,redis:true}),
    // 验证通知不会早于数据库提交。
    notifyClientAccount(id){assert.equal(inside,false);notifications.push(id);}});
  const post=(payload:object)=>app.inject({method:'POST',url,headers,payload});
  try{
    assert.equal((await post(recharge)).statusCode,403);
    permissions.push('commerce.grant');
    assert.equal((await post({...recharge,stars:0})).statusCode,400);
    assert.equal((await post({...membership,months:2})).statusCode,400);
    executionPermissions=[];
    assert.equal((await post(recharge)).statusCode,403);
    executionPermissions=undefined;
    active=false;
    assert.equal((await post(recharge)).statusCode,409);
    active=true;
    const first=await post(recharge);
    assert.equal(first.statusCode,200,first.body);
    const order=first.json().data;
    assert.equal(order.payment,'admin');
    assert.equal(order.quote.priceCents,0);
    assert.equal(order.quote.stars,150);
    assert.deepEqual((await post(recharge)).json().data,order);
    assert.equal((await post({...recharge,stars:151})).statusCode,409);
    const member=await post(membership);
    assert.equal(member.statusCode,200,member.body);
    assert.equal(member.json().data.term.dailyChats,250);
    assert.equal(member.json().data.quote.priceCents,0);
    assert.equal(credited,150);
    assert.equal(terms,1);
    assert.deepEqual(audit,[[actorId,'commerce.user.recharge',order.id],[actorId,'commerce.user.membership',member.json().data.id]]);
    assert.deepEqual(notifications,[userId,userId]);
    const detail=await app.inject({url:'/api/admin/v1/commerce/orders/'+order.id,headers});
    assert.equal(detail.json().data.reason,recharge.reason);
    const client=await app.inject({url:'/api/v1/commerce/orders',headers:{cookie:'aip_client_session='+'a'.repeat(64)}});
    assert.equal(client.statusCode,200,client.body);
    assert.doesNotMatch(client.body,/adminGrant|入账测试|会员测试/);
  }finally{await app.close();}
});

test('membership price edits and shared benefits produce independent, versioned quotes', async () => {
  const id = '4529b736-c76c-46ff-9c49-5f0446aa5ec2';
  const admin = '574af6ef-d162-4c34-a07b-c277c16383bd';
  let dailyChats = 50;
  let benefitVersion = 1;
  const packages = [1, 3, 12].map(months => ({months, plusPriceCents:3900, plusx5PriceCents:12900, enabled:true, version:1}));
  const db = {
    // 隔离账号、权限、报价和订单存储，验证两个配置接口及结算的写入参数。
    async query(sql: string, values: unknown[] = []) {
      const text = sql.trim();
      if (text.includes('from admin_sessions')) return {rows:[{id:admin,role_ids:[id]}]};
      if (text.includes('from admin_users')) return {rows:[{role_ids:[id]}]};
      if (text.includes('from admin_roles')) return {rows:[{code:'operations',permissions:['commerce.read','commerce.write']}]};
      if (text.includes('from user_sessions') || text.includes("status='active' for share")) return {rows:[{id}],rowCount:1};
      if (text.startsWith('select') && text.includes('from membership_packages')) {
        return {rows:values.length ? packages.filter(row => row.months === Number(values[0])) : packages};
      }
      if (text.startsWith('update membership_packages set plus_price_cents=')) {
        assert.doesNotMatch(text, /daily_chats|check_in_tickets|enabled/);
        const row = packages.find(item => item.months === values[0] && item.version === values[3])!;
        row.plusPriceCents = Number(values[1]);
        row.plusx5PriceCents = Number(values[2]);
        row.version++;
        return {rows:[],rowCount:1};
      }
      if (text === 'update membership_packages set version=version+1') {
        for (const row of packages) row.version++;
      }
      if (text.startsWith('update membership_benefits')) {
        assert.deepEqual(values, [60, 1]);
        dailyChats = Number(values[0]);
        benefitVersion++;
        return {rows:[],rowCount:1};
      }
      if (text.includes('from membership_benefits')) return {rows:[{dailyChats,version:benefitVersion}]};
      if (text.startsWith('with term_window')) return {rows:[{dailyChats:values[4],checkInTickets:values[5]}]};
      if (text.startsWith('insert into commerce_orders')) return {rows:[{quote:JSON.parse(String(values[4])),term:JSON.parse(String(values[5]))}]};
      return {rows:[]};
    },
    // 返回同一模拟事务连接。
    async connect() { return db; },
    // 释放模拟连接。
    release() {},
  };
  const app = buildApp({pool:db as unknown as pg.Pool,webOrigin:'http://localhost:3002',clientJwtKey:testClientJwtKey,
    clientAuthRateLimit:async()=>true,check:async()=>({postgres:true,redis:true})});
  const adminHeaders = {cookie:'aip_admin_session='+'a'.repeat(64)};
  const clientHeaders = {cookie:'aip_client_session='+'a'.repeat(64)};
  const prices = '/api/admin/v1/commerce/membership-packages';
  const benefits = '/api/admin/v1/commerce/membership-benefits';
  const price = {months:1,plusPriceCents:4200,plusx5PriceCents:13900,version:1};
  const checkout = (offerId:string,version:number,language='zh-CN') => app.inject({method:'POST',url:'/api/v1/commerce/checkout',headers:{...clientHeaders,language},
    payload:{requestId:randomUUID(),offerId,version}});
  try {
    assert.equal((await app.inject({method:'POST',url:prices,headers:adminHeaders,payload:{...price,dailyChats:99}})).statusCode,400);
    assert.equal((await app.inject({method:'POST',url:prices,headers:adminHeaders,payload:price})).statusCode,200);
    assert.equal((await app.inject({method:'POST',url:benefits,headers:adminHeaders,payload:{dailyChats:60,version:1,checkInTickets:9}})).statusCode,400);
    const saved = await app.inject({method:'POST',url:benefits,headers:adminHeaders,payload:{dailyChats:60,version:1}});
    assert.deepEqual(saved.json().data,{dailyChats:60,version:2});
    const expired=await checkout('plus-3',1);
    assert.equal(expired.statusCode,409);
    assert.equal(expired.json().error.code,'offerChanged');
    assert.ok(expired.json().requestId);
    const translated=await checkout('plus-3',1,'en');
    assert.equal(translated.json().error.code,expired.json().error.code);
    assert.notEqual(translated.json().error.message,expired.json().error.message);
    for (const row of packages) {
      for (const [tier,chats,tickets] of [['plus',60,2],['plusx5',300,10]] as const) {
        const response = await checkout(tier+'-'+row.months,row.version);
        assert.equal(response.statusCode,200,response.body);
        const {quote,term} = response.json().data;
        assert.equal(quote.priceCents,tier==='plus'?row.plusPriceCents:row.plusx5PriceCents);
        assert.equal(term.dailyChats,chats);
        assert.equal(term.checkInTickets,tickets);
      }
    }
  } finally { await app.close(); }
});

test('same-day check-in supplements only the unpaid membership rewards',async()=>{
  const id='4529b736-c76c-46ff-9c49-5f0446aa5ec2';
  let tier:'plus'|'plusx5'|null=null;
  let reward={chats:6,tickets:0,gift:'coffee',gifts:undefined};
  const tickets:number[]=[];
  const gifts:unknown[]=[];
  const db={
    // 模拟已有签到记录、当日生效的会员和写入账本。
    async query(sql:string,values:unknown[]=[]){
      if (sql.includes('from user_sessions') || sql.includes("status='active' for share")) return {rowCount:1,rows:[{id}]};
      if (sql.includes('from membership_terms where')) {
        return {rows:tier?[{tier,startAt:'2020-01-01T00:00:00.000Z',endAt:'2100-01-01T00:00:00.000Z',checkInTickets:tier==='plus'?2:10}]:[]};
      }
      if (sql.includes('qd.check_in_reward as reward')) return {rows:[{day:'2026-11-23',position:7,reward}]};
      if (sql.startsWith('update chat_quota_days set check_in_reward=')) {
        assert.equal(values[0],id);
        reward=JSON.parse(String(values[2]));
      } else if (sql.startsWith('update user_asset_balances')) {
        tickets.push(Number(values[1]));
      } else if (sql.startsWith('update user_gift_inventory')) {
        gifts.push(values[1]);
      } else assert.match(sql,/^(?:begin|commit|rollback|select pg_advisory_xact_lock)/);
      return {rowCount:1,rows:[]};
    },
    // 提供不连接真实数据库的事务客户端。
    async connect(){return db;},
    // 结束模拟事务客户端。
    release(){},
  };
  const app=buildApp({pool:db as unknown as pg.Pool,webOrigin:'http://localhost:3002',
    clientJwtKey:testClientJwtKey,clientAuthRateLimit:async()=>true,check:async()=>({postgres:true,redis:true})});
  const claim=async()=>{
    const response=await app.inject({url:'/api/v1/commerce/check-in',method:'POST',
      headers:{cookie:'aip_client_session='+'a'.repeat(64)},payload:{}});
    assert.equal(response.statusCode,200);
    return response.json().data;
  };
  try {
    assert.equal((await claim()).supplement,null);
    tier='plus';
    assert.deepEqual((await claim()).reward,{chats:6,tickets:2,gift:'chocolate',gifts:['coffee','chocolate']});
    await claim();
    tier='plusx5';
    assert.deepEqual((await claim()).reward,{chats:6,tickets:10,gift:'musicbox',gifts:['coffee','chocolate','musicbox']});
    await claim();
    assert.deepEqual(tickets,[2,8]);
    assert.deepEqual(gifts,['chocolate','musicbox']);
  } finally { await app.close(); }
});

test('liveness stays available when dependencies are down; readiness returns 503', async () => {
  const app = buildApp({ webOrigin: 'http://localhost:5173', check: async () => ({ postgres: false, redis: false }) });
  try {
    assert.equal((await app.inject('/api/health')).statusCode, 200);
    const ready = await app.inject('/api/ready');
    assert.equal(ready.statusCode, 503);
    assert.deepEqual(ready.json(), { status: 'degraded', checks: { postgres: false, redis: false } });
  } finally { await app.close(); }
});

test('readiness requires both PostgreSQL and Redis', async () => {
  for (const checks of [{ postgres: true, redis: false }, { postgres: false, redis: true }, { postgres: true, redis: true }]) {
    const app = buildApp({ webOrigin: 'http://localhost:5173', check: async () => checks });
    try {
      assert.equal((await app.inject('/api/ready')).statusCode, checks.postgres && checks.redis ? 200 : 503);
    } finally { await app.close(); }
  }
});

test('demo characters are labeled and unknown routes return 404', async () => {
  const app = buildApp({ webOrigin: 'http://localhost:5173', check: async () => ({ postgres: true, redis: true }) });
  try {
    const response = await app.inject('/api/v1/characters');
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().source, 'demo');
    assert.equal((await app.inject('/api/v1/missing')).statusCode, 404);
  } finally { await app.close(); }
});

test('discovery and chat expose direct CDN covers while same-origin serves only local images', async () => {
  const id = '4529b736-c76c-46ff-9c49-5f0446aa5ec2';
  const localId = '38aabe79-1b63-42cc-9d56-5af380bd3656';
  const cloudId = '9150709c-b599-428d-bb21-f95dc51c2f10';
  const domain = 'https://resources.example.test';
  const local = {id:localId,provider:'local',location:'local-storage',object_key:'admin/local.png'};
  const cloud = {id:cloudId,provider:'oss',location:'cloud-storage',object_key:'admin/cloud.png'};
  let cover=local;
  const picture=Buffer.from('image-bytes');
  const localAdapter: ObjectStorage = {
    provider:'local',location:local.location,
    // 模拟本地原图读取。
    async read(){return {body:picture};},
    // 封面只读测试无需写入。
    async put(){assert.fail('unexpected write');},
    // 封面只读测试无需删除。
    async remove(){assert.fail('unexpected removal');},
  };
  const cloudAdapter: ObjectStorage = {
    ...localAdapter,provider:'oss',location:cloud.location,
    // 公开 URL 构造和兼容接口都不应调用跳转路径。
    async read(){assert.fail('unexpected redirect');},
  };
  const storage={active:cloudAdapter,adapters:new Map([['local',localAdapter],['oss',cloudAdapter]])};
  const details={age:24,countryRegion:'CN',occupation:'Bookseller',signature:'See you at the beach',publicDescription:'经营一家独立书店。'};
  let profilePublished=true;
  let hasConversation=true;
  let offline=false;
  let ownsCompanion=false;
  const pool = {
    // 模拟角色发布数据与会话授权，整个测试无需真实数据库、对象存储或 Redis。
    async query(sql: string, values?: unknown[]) {
      if(sql.includes('from user_sessions'))return {rows:[{id:'22700668-d521-41a9-ad4c-226f2ff81fab'}]};
      if(sql.includes('cf.mime_type\n      from characters')){
        assert.match(sql,/cf\.provider='local'/);
        const historyLookup=sql.includes('from chat_conversations');
        if(historyLookup)assert.deepEqual(values,[id,'22700668-d521-41a9-ad4c-226f2ff81fab']);
        const canRead=historyLookup ? hasConversation : !offline;
        return {rows:canRead && cover.provider==='local'?[{...cover,mime_type:'image/png'}]:[]};
      }
      if(sql.includes('as details')){
        assert.match(sql,/c\.published_data->>'publicDescription'/);
        assert.doesNotMatch(sql,/published_data->>'description'/);
        assert.deepEqual(values,['22700668-d521-41a9-ad4c-226f2ff81fab',id,'en']);
        assert.doesNotMatch(sql,/sale\.kind='sale'/);
        return {rows:[{character_id:id,name:'小林',published:profilePublished,has_conversation:hasConversation,owns_companion:ownsCompanion,cover,details}]};
      }
      if(sql.includes('as published,')){
        assert.doesNotMatch(sql,/sale\.kind='sale'/);
        return {rows:[{character_id:id,name:'小林',published:profilePublished,owns_companion:ownsCompanion,cover}]};
      }
      assert.match(sql, /c\.status='published'.*c\.private_owner_id is null/);
      assert.doesNotMatch(sql, /publicDescription|public_description|published_data->>'description'/);
      const card = {id,name:'小林',gender:'女',age:24,occupation:'店主',signature:'海边见',countryRegion:null,cover};
      return { rows: [card] };
    },
  } as unknown as pg.Pool;
  const app=Fastify();
  app.decorate('clientJwtKey',testClientJwtKey);
  registerDiscovery(app,pool,storage,domain);
  app.register(async chat=>registerClientChat(chat,pool,async()=>true,'redis://127.0.0.1:1',storage,domain),{prefix:'/api/v1/chat'});
  try {
    const response = await app.inject('/api/v1/discovery/characters');
    assert.equal(response.statusCode,200);
    const [card] = response.json().data;
    assert.equal(card.signature,'海边见');
    assert.equal(card.description,undefined);
    assert.equal(card.cover,undefined);
    const localUrl=`/api/v1/discovery/characters/${id}/cover?v=${localId}`;
    assert.equal(card.coverUrl,localUrl);
    const localImage=await app.inject(localUrl);
    assert.equal(localImage.statusCode,200);
    assert.deepEqual(localImage.rawPayload,picture);
    cover=cloud;
    const refreshed=await app.inject('/api/v1/discovery/characters');
    assert.equal(refreshed.statusCode,200);
    assert.equal(refreshed.json().data[0].coverUrl,domain+'/'+cloud.object_key);
    const headers={cookie:'aip_client_session='+'a'.repeat(64),language:'en'};
    const conversation=await app.inject({url:'/api/v1/chat',headers});
    const profile=await app.inject({url:'/api/v1/chat/'+id+'/profile',headers});
    assert.equal(conversation.json().data[0].coverUrl,domain+'/'+cloud.object_key);
    assert.equal(conversation.json().data[0].details,undefined);
    assert.equal(profile.json().data.coverUrl,domain+'/'+cloud.object_key);
    assert.deepEqual(profile.json().data.details,details);
    profilePublished=false;
    const profileUrl='/api/v1/chat/'+id+'/profile';
    const unavailable=(await app.inject({url:profileUrl,headers})).json().data;
    assert.equal(unavailable.canSend,false);
    assert.deepEqual(unavailable.details,details);
    assert.equal(unavailable.coverUrl,domain+'/'+cloud.object_key);
    const [readOnlyChat]=(await app.inject({url:'/api/v1/chat',headers})).json().data;
    assert.equal(readOnlyChat.canSend,false);
    assert.equal(readOnlyChat.coverUrl,domain+'/'+cloud.object_key);

    offline=true;
    cover=local;
    const offlineProfile=(await app.inject({url:profileUrl,headers})).json().data;
    assert.equal(offlineProfile.coverUrl,localUrl);
    assert.deepEqual(offlineProfile.details,details);
    const historyCover=await app.inject({url:localUrl,headers});
    assert.equal(historyCover.statusCode,200);
    assert.deepEqual(historyCover.rawPayload,picture);
    assert.equal((await app.inject(localUrl)).statusCode,404);
    hasConversation=false;
    assert.equal((await app.inject({url:localUrl,headers})).statusCode,404);
    offline=false;
    cover=cloud;
    const unrelated=(await app.inject({url:profileUrl,headers})).json().data;
    assert.equal(unrelated.details,undefined);
    assert.equal(unrelated.coverUrl,null);
    hasConversation=true;
    ownsCompanion=true;
    profilePublished=true;
    for (const url of ['/api/v1/chat','/api/v1/chat/'+id+'/profile']) {
      const result=await app.inject({url,headers});
      assert.equal(result.statusCode,200,result.body);
      const {data}=result.json();
      const entry=Array.isArray(data)?data[0]:data;
      assert.equal(entry.canSend,true);
      assert.equal(entry.coverUrl,domain+'/'+cloud.object_key);
    }
    const sameOrigin=await app.inject(localUrl);
    assert.equal(sameOrigin.statusCode,404);
    assert.equal(sameOrigin.headers.location,undefined);
  } finally { await app.close(); }
});

test('discovery recommends the opposite gender and scopes favorites to the current account', async () => {
  const userId = '22700668-d521-41a9-ad4c-226f2ff81fab';
  const characterId = '4529b736-c76c-46ff-9c49-5f0446aa5ec2';
  let favorited = false;
  let count = 0;
  let accountGender: '男' | '女' | null = '男';
  let recommendedGender = '女';
  const pool = {
    // 隔离鉴权与列表查询，确认推荐性别和收藏归属来自登录账号。
    async query(sql: string, values: unknown[]) {
      if (sql.includes('from user_sessions')) return { rows: [{ id: userId, gender: accountGender }] };
      assert.match(sql, /f\.user_id=\$3/);
      assert.match(sql, /coalesce\(s\.chat_starts,0\)\+coalesce\(s\.favorites,0\)/);
      const filter = values[3];
      if (filter === 'all') {
        assert.deepEqual(values.slice(0,2), ['林间','']);
        assert.match(sql, /strpos\(lower\(c\.published_data->>'name'\),lower\(\$1\)\)>0/);
        assert.match(sql, /c\.private_owner_id is null or \$4='favorites'/);
        return { rows: [{ id: characterId, name: '林间', gender: '男', favorited: false, canChat: true, cover: null }] };
      }
      const expectedGender = filter === 'women' ? '女' : filter === 'men' ? '男' : filter === 'recommended' ? recommendedGender : '';
      assert.deepEqual(values.slice(1,3), [expectedGender, userId]);
      return { rows: filter === 'favorites' && !favorited ? [] : [{ id: characterId, gender: expectedGender, favorited, canChat: true, cover: null }] };
    },
    // 模拟收藏关系及汇总写入，验证重复请求不会重复计数。
    async connect() {
      return {
        async query(sql: string, values: unknown[] = []) {
          if (sql.includes('pg_advisory_xact_lock') || ['begin','commit','rollback'].includes(sql)) return { rowCount: 0 };
          if (sql.startsWith('select 1 from character_favorites')) return { rowCount: Number(favorited) };
          if (sql.startsWith('select id from characters')) return { rowCount: 1 };
          if (sql.startsWith('insert into character_favorites')) { favorited = true; return { rowCount: 1 }; }
          if (sql.startsWith('delete from character_favorites')) {
            const rowCount = Number(favorited);
            favorited = false;
            return { rowCount };
          }
          assert.match(sql, /update character_statistics/);
          assert.equal(values[0], characterId);
          count += Number(values[1]);
          return { rowCount: 1 };
        },
        release() {},
      };
    },
  } as unknown as pg.Pool;
  const app = buildApp({ pool, webOrigin:'http://localhost:3002', check:async()=>({postgres:true,redis:true}),
    clientJwtKey:testClientJwtKey,clientAuthRateLimit: async () => true });
  const url = '/api/v1/discovery/characters';
  const favoriteUrl = url + '/' + characterId + '/favorite';
  const headers = { cookie: 'aip_client_session=' + 'a'.repeat(64) };
  try {
    assert.equal((await app.inject(url + '?filter=favorites')).statusCode,401);
    const searchUrl = url + '?filter=all&keyword=' + encodeURIComponent('林间');
    for (const searchHeaders of [headers, {}]) {
      const result = await app.inject({ url: searchUrl, headers: searchHeaders });
      assert.equal(result.statusCode, 200);
      assert.equal(result.json().data[0].gender, '男');
    }
    for (const [gender,expected] of [['男','女'],['女','男'],[null,'']] as const) {
      accountGender = gender;
      recommendedGender = expected;
      const result = await app.inject({url,headers});
      assert.equal(result.statusCode,200);
      assert.equal(result.json().data[0].gender,expected);
    }
    assert.equal((await app.inject({url:url+'?filter=men',headers})).statusCode,200);
    assert.equal((await app.inject({url:url+'?filter=women',headers})).statusCode,200);
    assert.equal((await app.inject({method:'PUT',url:favoriteUrl,payload:{favorited:true}})).statusCode,401);
    assert.equal((await app.inject({method:'PUT',url:favoriteUrl,headers:{...headers,origin:'https://other.test'},payload:{favorited:true}})).statusCode,403);
    for (const desired of [true,true,false,false]) {
      const response = await app.inject({method:'PUT',url:favoriteUrl,headers,payload:{favorited:desired}});
      assert.equal(response.statusCode,200);
      assert.equal(response.json().data.favorited,desired);
      assert.equal(count,Number(desired));
      const list = await app.inject({url:url+'?filter=favorites',headers});
      assert.equal(list.json().data.length,Number(desired));
    }
  } finally { await app.close(); }
});

test('AI task endpoint rejects an invalid model identifier before accessing external dependencies', async () => {
  const app = Fastify();
  const pool = { query: async () => { assert.fail('无效参数不应查询数据库'); } } as unknown as pg.Pool;
  registerAIRoutes(app, pool);
  try {
    const id='26a49919-00cd-4b5d-b0ef-796de31890cd';
    const response = await app.inject({ method: 'POST', url: '/ai/tasks', payload: { id, kind: 'chat-test',messages:[{role:'user',content:'测试'}],modelId: '../invalid' } });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error.code, 'AI_INPUT_INVALID');
    for (const kind of ['chat','test']) {
      const retired=await app.inject({method:'POST',url:'/ai/tasks',payload:{id,kind}});
      assert.equal(retired.statusCode,409);
      assert.equal(retired.json().error.code,'AI_TEST_KIND_RETIRED');
    }
  } finally { await app.close(); }
});

test('AI task endpoint never substitutes a healthy model for an unavailable explicit selection', async () => {
  for (const scenario of [
    { id: 'missing', enabled: true, configured: true, blocked: false, status: 400, code: 'AI_SELECTED_MODEL_NOT_FOUND' },
    { id: 'selected', enabled: false, configured: true, blocked: false, status: 400, code: 'AI_SELECTED_MODEL_DISABLED' },
    { id: 'selected', enabled: true, configured: false, blocked: false, status: 503, code: 'AI_NOT_CONFIGURED' },
    { id: 'selected', enabled: true, configured: true, blocked: true, status: 503, code: 'AI_SELECTED_MODEL_UNAVAILABLE' },
    { id: 'selected', enabled: true, configured: true, blocked: false, status: 409, code: 'AI_SELECTED_MODEL_CHANGED' },
  ]) {
    const app = Fastify();
    const pool = {
      // 隔离数据库，提供可用备用模型，禁止进入事务或真实队列。
      async query(sql: string) {
        if (sql.startsWith('select id,balance_result')) return {rows:[]};
      if (sql.startsWith('select * from ai_settings')) return { rows: [{ version: 1, models: [{ id: 'selected', model: 'gpt-5-mini', enabled: scenario.enabled }, { id: 'backup', model: 'gpt-4.1-mini', enabled: true }], runtime: { selected: { blocked: scenario.blocked, unavailableUntil: 0 } } }] };
        if (sql.startsWith('select id,key_hint,version from ai_connections')) return { rows: [{ id: 'openai:backup', key_hint: 'test', version: 1 }, ...(scenario.configured ? [{ id: 'openai:selected', key_hint: 'test', version: 1 }] : [])] };
        assert.fail('指定模型校验失败后不应提交任务');
      },
      // 拒绝真实数据库事务，确保用例没有访问外部依赖。
      async connect() { assert.fail('不得创建任务事务'); },
    } as unknown as pg.Pool;
    registerAIRoutes(app, pool);
    try {
      const response = await app.inject({ method: 'POST', url: '/ai/tasks', payload: { id: '26a49919-00cd-4b5d-b0ef-796de31890cd', kind: 'chat-test',messages:[{role:'user',content:'测试'}],modelId: scenario.id, ...(scenario.code === 'AI_SELECTED_MODEL_CHANGED' ? { expectedModel: 'gpt-4.1-mini' } : {}) } });
      assert.equal(response.statusCode, scenario.status);
      assert.equal(response.json().error.code, scenario.code);
    } finally { await app.close(); }
  }
});

test('AI task details expose media snapshots and saved input across administrators', async () => {
  const administrator = 'test-administrator';
  const videoId = '26a49919-00cd-4b5d-b0ef-796de31890cd';
  const speechId = '11f56b35-72cd-4f65-b126-8aa3de1632b2';
  const result = {
    upstreamRequests: { submission: { method: 'POST', body: { text: '测试内容' } } },
    upstreamResponses: { result: { status: 2 } },
  };
  const prompt = '已保存的测试输入';
  let owned = false;
  const pool = {
    // 模拟有供应商快照的其他管理员任务与仅保存原始输入的本人任务。
    async query(sql: string, values: unknown[]) {
      if (sql.includes('null::text as input')) return { rows: [] };
      const id = values[0];
      const task = { id, kind: id === videoId ? 'video' : 'speech', status: 'completed' };
      if (owned) {
        if (sql.includes('t.admin_user_id is distinct from $2') || sql.startsWith('update ai_tasks')) return { rows: [] };
        assert.match(sql, /where id=\$1 and admin_user_id=\$2/);
        return { rows: [{ ...task, input: { prompt }, result: null }] };
      }
      assert.match(sql, /t.admin_user_id is distinct from \$2/);
      assert.match(sql, /when t.kind='client-voice' or t.kind=any\(\$3::text\[\]\)/);
      assert.match(sql, /'upstreamRequests',t.result->'upstreamRequests','upstreamResponses',t.result->'upstreamResponses'/);
      assert.match(sql, /t.kind=any\(\$3::text\[\]\) then t.input->>'prompt' end as prompt/);
      assert.deepEqual(values.slice(1), [administrator, ['image', 'image-edit', 'video', 'speech']]);
      return { rows: [{ ...task, result, prompt }] };
    },
  } as unknown as pg.Pool;
  const app = Fastify();
  app.addHook('preHandler', async request => {
    (request as typeof request & { admin: { id: string } }).admin = { id: administrator };
  });
  registerAIRoutes(app, pool);
  try {
    for (const isOwner of [false, true]) {
      owned = isOwner;
      for (const id of [videoId, speechId]) {
        const response = await app.inject(`/ai/tasks/${id}`);
        assert.equal(response.statusCode, 200);
        const { data } = response.json();
        if (!owned) assert.equal(data.payloadVisible, true);
        assert.equal(data.canManage, owned);
        assert.equal(data.prompt, prompt);
        assert.deepEqual(data.result, owned ? null : result);
      }
    }
  } finally { await app.close(); }
});

test('AI task list and detail return the same error description', async () => {
  const taskId = '26a49919-00cd-4b5d-b0ef-796de31890cd';
  const administrator = 'test-administrator';
  const task = { id: taskId, kind: 'test', status: 'failed', result: null, error_code: 'AI_QUOTA_EXHAUSTED', error_message: 'OpenAI API 余额不足或达到用量上限', created_at: '2026-11-18T00:00:00Z', started_at: '2026-11-18T00:00:00.035Z', finished_at: '2026-11-18T00:00:08.087Z' };
  let category = 'chat';
  const pool = {
    // 验证列表全局查询与本人详情保留一致的错误信息。
    async query(sql: string, values: unknown[]) {
      if (sql.startsWith('update ai_tasks')) {
        assert.deepEqual(values, [taskId, administrator]);
        return { rows: [], rowCount: 0 };
      }
      if (sql.startsWith('select count(*)::int as total from ai_tasks')) {
        assert.deepEqual(values, ['', '', category]);
        return { rows: [{total:1}] };
      }
      if (sql.startsWith('select status,count(*)::int as count from ai_tasks')) {
        assert.deepEqual(values, [category]);
        return { rows: [{status:'failed',count:1}] };
      }
      if (sql.startsWith('select id,kind,status,') && sql.includes('limit $4 offset $5')) {
        assert.ok(sql.includes('error_message'));
        assert.ok(sql.includes('started_at,finished_at'));
        assert.doesNotMatch(sql.slice(sql.lastIndexOf('from ai_tasks where')), /admin_user_id/);
        assert.match(sql, /where queue_scope=\$3/);
        assert.deepEqual(values, ['', '', category, 20, 0, administrator]);
        return { rows: [category==='image-edit' ? { ...task, kind:'client-photo' } : task] };
      }
      if (sql.includes('null::text as input')) {
        assert.deepEqual(values, [taskId]);
        return { rows: [] };
      }
      if(sql.includes('t.admin_user_id is distinct from $2'))return {rows:[]};
      assert.ok(sql.includes('where id=$1 and admin_user_id=$2'));
      assert.deepEqual(values, [taskId, administrator]);
      return { rows: [task] };
    },
  } as unknown as pg.Pool;
  const app = Fastify();
  app.addHook('preHandler', async request => {
    (request as typeof request & { admin: { id: string } }).admin = { id: administrator };
  });
  registerAIRoutes(app, pool);
  try {
    const list = await app.inject('/ai/tasks');
    const detail = await app.inject(`/ai/tasks/${taskId}`);
    assert.equal(list.statusCode, 200);
    assert.equal(detail.statusCode, 200);
    assert.equal(list.json().data[0].error_message, task.error_message);
    assert.equal(list.json().data[0].error_message, detail.json().data.error_message);
    assert.equal(list.json().data[0].error_code, detail.json().data.error_code);
    assert.equal(list.json().data[0].started_at, detail.json().data.started_at);
    assert.equal(list.json().data[0].finished_at, detail.json().data.finished_at);
    category = 'image-edit';
    const photoTasks = await app.inject('/ai/tasks?kind=image-edit');
    assert.equal(photoTasks.statusCode, 200);
    assert.equal(photoTasks.json().data[0].kind, 'client-photo');
    assert.equal((await app.inject('/ai/tasks?kind=unknown')).statusCode, 400);
  } finally { await app.close(); }
});

test('chat, opening and summary payloads require a super administrator and record access', async () => {
  const taskId = '26a49919-00cd-4b5d-b0ef-796de31890cd';
  const attempt = { provider: 'deepseek', model: 'deepseek-flash', status: 'failed', code: 'AI_CHAT_OUTPUT_INVALID', elapsedMs: 120,
    usage: { inputTokens: 52, outputTokens: 10, totalTokens: 62 } } as const;
  const upstreamRequest = { messages: [
    { role: 'system', content: '<text memory="用户喜欢读书" memorySource="4">我记住了。</text>' },
    { role: 'user', content: '<relevant_memories><memory>喜欢读书</memory></relevant_memories>' },
  ] };
  const upstreamResponse = { content: '<replies><text memory="用户的生日是10月5日" memoryDate="10-05" memorySource="4">我记住了。</text></replies>' };
  const [snapshot] = chatTaskMetrics([{ ...attempt, upstreamRequest, upstreamResponse }]).attempts;
  const audits: unknown[][] = [];
  let kind = 'client-chat';
  const pool = {
    // 模拟数据库的权限投影与审计，避免连接真实数据库或模型。
    async query(sql: string, values: unknown[]) {
      if (sql.startsWith('insert into admin_audit_logs')) {
        audits.push(values);
        return { rows: [] };
      }
      assert.deepEqual(values, [taskId]);
      assert.ok(sql.includes("kind in ('client-chat','chat-opening','chat-summary')"));
      assert.ok(sql.includes('null::text as input'));
      const includesPayload = sql.includes('from chat_messages');
      assert.equal(sql.includes("input->>'instructions'"), includesPayload);
      return { rows: [{ id: taskId, kind, status: 'failed', result: { attempts: [includesPayload ? snapshot : attempt] } }] };
    },
  } as unknown as pg.Pool;
  const app = Fastify();
  app.addHook('preHandler', async request => {
    (request as typeof request & { admin: { id: string; superAdmin: boolean } }).admin = {
      id: 'test-administrator', superAdmin: request.headers['x-test-admin'] === 'super',
    };
  });
  registerAIRoutes(app, pool);
  try {
    const url = `/ai/tasks/${taskId}`;
    for (const source of ['client-chat','chat-opening','chat-summary']) {
      kind = source;
      audits.length = 0;
      const restricted = await app.inject(url);
      assert.equal(restricted.statusCode, 200);
      assert.equal(restricted.json().data.kind, source);
      assert.equal(restricted.json().data.payloadVisible, false);
      assert.deepEqual(restricted.json().data.result.attempts, [attempt]);
      assert.deepEqual(audits, []);
      const authorized = await app.inject({ url, headers: { 'x-test-admin': 'super' } });
      assert.equal(authorized.statusCode, 200);
      assert.equal(authorized.headers['cache-control'], 'private, no-store');
      assert.equal(authorized.json().data.payloadVisible, true);
      assert.deepEqual(authorized.json().data.result.attempts, [{ ...snapshot, upstreamRequest, upstreamResponse }]);
      assert.deepEqual(audits, [['test-administrator', `ai.${source}.diagnostics.read`, taskId]]);
    }
  } finally { await app.close(); }
});

test('AI configuration endpoint keeps provider keys isolated and preserves legacy OpenAI channels', async () => {
  const app = Fastify();
  const pool = {
    // 提供供应商隔离的数据库替身，不读取真实密钥。
    async query(sql: string, values?: unknown[]) {
      if (sql.startsWith('select count')) return { rows: [{ waiting: 0, running: 0 }] };
      if (sql.startsWith('select * from ai_settings')) return { rows: [{ version: 1, models: [{ id: 'shared', model: 'gpt-5-mini', enabled: true }, { id: 'deep', provider: 'deepseek', model: 'deepseek-flash', enabled: true }], runtime: { shared: { blocked: true, unavailableUntil: Date.now() + 60000, code: 'AI_QUOTA_EXHAUSTED', executions: 5, failures: 2 } } }] };
      if (sql.startsWith('select id,balance_result from ai_connections')) {
        assert.deepEqual(values, [['deepseek:deep']]);
        return { rows: [] };
      }
      assert.ok(sql.startsWith('select id,key_hint,version from ai_connections'));
      assert.deepEqual(values, [['openai:shared', 'deepseek:deep']]);
      return { rows: [{ id: 'openai:shared', key_hint: '1111', version: 1 }, { id: 'openai:deep', key_hint: '2222', version: 1 }] };
    },
  } as unknown as pg.Pool;
  registerAIRoutes(app, pool);
  try {
    const response = await app.inject('/ai/settings');
    assert.equal(response.statusCode, 200);
    const data = response.json().data;
    assert.equal(data.models[0].provider, 'openai');
    assert.equal(data.models[0].configured, true);
    assert.deepEqual(data.runtime.shared, { blocked:false,unavailableUntil:0,code:'AI_QUOTA_EXHAUSTED',executions:5,failures:2 });
    assert.equal(data.models[1].provider, 'deepseek');
    assert.equal(data.models[1].configured, false);
    assert.equal(data.models[1].keyHint, '');
    assert.ok(data.providers.deepseek.models.includes('deepseek-flash'));
    assert.equal(response.body.includes('2222'), false);
  } finally { await app.close(); }
});

test('AI settings endpoint rejects unsupported provider and model pairs without external access', async () => {
  const app = Fastify();
  const pool = { query: async () => { assert.fail('错误的供应商模型组合不应访问数据库'); } } as unknown as pg.Pool;
  registerAIRoutes(app, pool);
  try {
    for (const pair of [{ provider: 'openai', model: 'deepseek-flash' }, { provider: 'deepseek', model: 'gpt-5-mini' }, { provider: 'unknown', model: 'deepseek-flash' }]) {
      const response = await app.inject({ method: 'POST', url: '/ai/settings', payload: { version: 0, models: [{ id: 'selected', ...pair, enabled: true }] } });
      assert.equal(response.statusCode, 400);
      assert.equal(response.json().error.code, 'AI_INPUT_INVALID');
    }
  } finally { await app.close(); }
});

test('AI task detail preserves usage separately for failed and successful model attempts', async () => {
  const taskId = '26a49919-00cd-4b5d-b0ef-796de31890cd';
  const attempts = [
    { model: 'gpt-5-mini', status: 'failed', code: 'AI_RESPONSE_INCOMPLETE', elapsedMs: 100, usage: { inputTokens: 80, outputTokens: 16, totalTokens: 96 } },
    { model: 'deepseek-flash', status: 'completed', elapsedMs: 150, usage: { inputTokens: 90, outputTokens: 70, totalTokens: 160 } },
  ];
  const pool = {
    // 隔离外部数据库，返回具有不同供应商用量的任务记录。
    async query(sql: string) {
      if (sql.startsWith('update')) return { rows: [], rowCount: 0 };
      return { rows: [{ id: taskId, status: 'completed', result: { model: 'deepseek-flash', usage: attempts[1]!.usage, attempts } }] };
    },
  } as unknown as pg.Pool;
  const app = Fastify();
  app.addHook('preHandler', async request => {
    (request as typeof request & { admin: { id: string } }).admin = { id: 'test-administrator' };
  });
  registerAIRoutes(app, pool);
  try {
    const response = await app.inject(`/ai/tasks/${taskId}`);
    assert.equal(response.statusCode, 200);
    const result = response.json().data.result;
    assert.equal(result.attempts[0].usage.totalTokens, 96);
    assert.equal(result.attempts[1].usage.totalTokens, 160);
    assert.equal(result.attempts[0].status, 'failed');
    assert.equal(result.attempts[1].status, 'completed');
  } finally { await app.close(); }
});

// 构造接口用 multipart 数据，允许元数据在文件前后出现。
function mediaUploadBody(body: Buffer, metadata: unknown, mime: string, fileFirst = false) {
  const boundary = 'aip-file-metadata-boundary';
  const file = Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="sample"\r\nContent-Type: ${mime}\r\n\r\n`), body, Buffer.from('\r\n')]);
  const field = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="metadata"\r\n\r\n${JSON.stringify(metadata)}\r\n`);
  return { payload: Buffer.concat([...(fileFirst ? [file, field] : [field, file]), Buffer.from(`--${boundary}--\r\n`)]), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

test('file upload validates media metadata before persisting and returns dimensions or duration', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ5kAAAAASUVORK5CYII=', 'base64');
  const wav = Buffer.alloc(46); wav.write('RIFF'); wav.writeUInt32LE(38, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write('data', 36); wav.writeUInt32LE(2, 40);
  const mp4 = Buffer.from('000000186674797069736f6d0000020069736f6d6d703431', 'hex');
  for (const [index, example] of [
    { body: png, mime: 'image/png', metadata: { width: 1, height: 1, durationMs: null } },
    { body: wav, mime: 'audio/wav', metadata: { width: null, height: null, durationMs: 1000 } },
    { body: mp4, mime: 'video/mp4', metadata: { width: 320, height: 240, durationMs: 1250 } },
  ].entries()) {
    const app = Fastify(); app.register(multipart);
    app.addHook('preHandler', async request => { (request as typeof request & { admin: { id: string } }).admin = { id: 'metadata-owner' }; });
    let inserted = false; let stored = false;
    const pool = {
      // 隔离数据库，检查宽高时长与归属在写入对象前已进入入库参数。
      async query(sql: string, values: unknown[]) {
        if (sql.startsWith('insert')) {
          assert.equal(values[1], 'metadata-owner');
          assert.deepEqual(values.slice(9,12), [example.metadata.width, example.metadata.height, example.metadata.durationMs]);
          assert.equal(values[12],null);
          inserted = true;
        } else { assert.ok(stored); assert.ok(sql.includes("status=$2")); assert.equal(values[1],'ready'); }
        return { rows: [] };
      },
    } as unknown as pg.Pool;
    const storage: ObjectStorage = {
      provider: index === 2 ? 'r2' : 'local', location: 'test-storage',
      // 用内存替身检查存储顺序，不访问磁盘或云存储。
      async put(_key, body) { assert.ok(inserted); assert.deepEqual(body, example.body); stored = true; },
      // 本用例不执行真实删除。
      async remove() {},
      // 本用例不读取真实对象。
      async read() { return {}; },
    };
    registerFileRoutes(app, pool, { active: storage, adapters: new Map([['local', storage]]) });
    try {
      const response = await app.inject({ method: 'POST', url: '/files', ...mediaUploadBody(example.body, example.metadata, example.mime, index === 1) });
      assert.equal(response.statusCode, 200, response.body);
      const data = response.json().data;
      assert.equal(data.url, undefined);
      assert.ok(index === 2 ? data.path.startsWith('/materials/video/') : data.path.startsWith('/api/admin/v1/files/'));
      assert.equal(data.width, example.metadata.width);
      assert.equal(data.height, example.metadata.height);
      assert.equal(data.durationMs, example.metadata.durationMs);
      assert.ok(stored);
    } finally { await app.close(); }
  }
});

test('file upload accepts the exact image byte limit and rejects a one-byte overflow before storage', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ5kAAAAASUVORK5CYII=', 'base64');
  const limit = 2_097_152;
  const app = Fastify(); app.register(multipart);
  app.addHook('preHandler', async request => { (request as typeof request & { admin: { id: string } }).admin = { id: 'size-owner' }; });
  const writtenSizes: unknown[] = [];
  const storedSizes: number[] = [];
  const pool = {
    // 用内存替身记录入库大小。
    async query(sql: string, values: unknown[]) {
      if (sql.startsWith('insert')) writtenSizes.push(values[7]);
      return { rows: [] };
    },
  } as unknown as pg.Pool;
  const storage: ObjectStorage = {
    provider: 'local', location: 'test-storage',
    // 用内存替身记录对象实际字节数。
    async put(_key, body) { storedSizes.push(body.length); },
    // 本用例不删除存储对象。
    async remove() {},
    // 本用例不读取存储对象。
    async read() { return {}; },
  };
  registerFileRoutes(app, pool, { active: storage, adapters: new Map([['local', storage]]) });
  try {
    for (const size of [limit - 1, limit, limit + 1]) {
      const body = Buffer.alloc(size);
      png.copy(body);
      const response = await app.inject({ method: 'POST', url: '/files', ...mediaUploadBody(body, { width: 1, height: 1, durationMs: null }, 'application/octet-stream') });
      if (size <= limit) {
        assert.equal(response.statusCode, 200, response.body);
        assert.equal(response.json().data.size, size);
      } else {
        assert.equal(response.statusCode, 413, response.body);
        assert.match(response.json().error.message, /2,097,152.*2,097,153/);
      }
    }
    assert.deepEqual(writtenSizes, [limit - 1, limit]);
    assert.deepEqual(storedSizes, writtenSizes);
  } finally { await app.close(); }
});

test('file upload rejects invalid or mismatched metadata before database and storage writes', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ5kAAAAASUVORK5CYII=', 'base64');
  const app = Fastify(); app.register(multipart);
  const pool = { query: async () => { assert.fail('非法元数据不得写入数据库'); } } as unknown as pg.Pool;
  const storage: ObjectStorage = {
    provider: 'local', location: 'test-storage',
    // 拒绝非法元数据进入存储层。
    async put() { assert.fail('非法元数据不得上传存储'); },
    // 本用例不执行删除。
    async remove() {},
    // 本用例不读取对象。
    async read() { return {}; },
  };
  registerFileRoutes(app, pool, { active: storage, adapters: new Map([['local', storage]]) });
  try {
    for (const metadata of [null, {}, { width: 0, height: 1, durationMs: null }, { width: 1.5, height: 1, durationMs: null }, { width: 1, height: 1, durationMs: 1000 }, { width: 1, height: 1, durationMs: null, ownerId: 'other' }]) {
      const response = await app.inject({ method: 'POST', url: '/files', ...mediaUploadBody(png, metadata, 'image/png') });
      assert.equal(response.statusCode, 400, response.body);
    }
  } finally { await app.close(); }
});


test('public configuration returns only resource domain and a fresh millisecond timestamp without dependencies', async () => {
  const app = buildApp({ resourceDomain: 'https://resources.example.com', webOrigin: 'http://localhost:5173', check: async () => { assert.fail('综合配置不依赖健康检查或数据库'); } });
  try {
    const before = Date.now();
    const response = await app.inject('/api/v1/config');
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['cache-control'], 'no-store');
    const data = response.json().data;
    assert.deepEqual(Object.keys(data).sort(), ['resourceDomain', 'serverTimestamp']);
    assert.equal(data.resourceDomain, 'https://resources.example.com');
    assert.ok(Number.isInteger(data.serverTimestamp) && data.serverTimestamp >= before && data.serverTimestamp <= Date.now());
  } finally { await app.close(); }
});

test('resource list applies ownership, filters and bounded pagination without exposing storage internals', async () => {
  const app = Fastify();
  const owner = 'resource-admin';
  app.addHook('preHandler', async request => { (request as typeof request & { admin: { id: string } }).admin = { id: owner }; });
  let calls = 0;
  const pool = {
    // 核对每个查询都限定资源归属和相同筛选条件。
    async query(sql: string, values: unknown[]) {
      calls++;
      assert.ok(sql.includes("owner_admin_id=$1 and status='ready' and deleted_at is null"));
      assert.ok(sql.includes('tags @>'));
      assert.deepEqual(values.slice(0, 4), [owner, 'image', 'photo', '封面']);
      if (sql.startsWith('select count')) return { rows: [{ total: 25 }] };
      assert.deepEqual(values.slice(4), [12, 12]);
      assert.ok(sql.includes('order by created_at desc,id desc'));
      return { rows: [{ id: 'file-id', provider: 'r2', object_key: 'admin/owner/photo.png', original_name: 'photo.png', mime_type: 'image/png', size: 100, width: 10, height: 20, duration_ms: null, tags: ['封面'], version: 2, created_at: new Date('2026-11-18T00:00:00Z') }] };
    },
  } as unknown as pg.Pool;
  registerFileRoutes(app, pool, { active: {} as ObjectStorage, adapters: new Map() });
  try {
    const response = await app.inject('/files?type=image&keyword=photo&tag=%E5%B0%81%E9%9D%A2&page=2&pageSize=12');
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['cache-control'], 'private, no-store');
    const { data, pagination } = response.json();
    assert.deepEqual(pagination, { page: 2, pageSize: 12, total: 25 });
    assert.equal(data[0].path, '/admin/owner/photo.png');
    assert.deepEqual(data[0].tags, ['封面']);
    assert.equal(data[0].createdAt, '2026-11-18T00:00:00.000Z');
    assert.equal(data[0].provider, undefined);
    assert.equal(data[0].object_key, undefined);
    assert.equal(calls, 2);
    for (const query of ['pageSize=101', 'page=0', 'type=other', 'ownerId=another']) {
      assert.equal((await app.inject(`/files?${query}`)).statusCode, 400);
    }
    assert.equal(calls, 2);
  } finally { await app.close(); }
});

test('admin material library and task diagnostics serve the same encrypted chat photo', async () => {
  const app = Fastify();
  const owner = 'photo-material-owner';
  const id = '989f712a-3695-4724-9e91-8dc0176ae119';
  const taskId = '26a49919-00cd-4b5d-b0ef-796de31890cd';
  const previousKey = process.env.AI_SECRETS_KEY;
  process.env.AI_SECRETS_KEY = Buffer.alloc(32, 7).toString('base64');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aMC8AAAAASUVORK5CYII=', 'base64');
  const photo = {
    id, status:'chat-private', provider:'oss', location:'test-oss', object_key:'chat-private/object.bin', original_name:'聊天生图.png',
    mime_type:'image/png', size:png.length, width:1, height:1, duration_ms:null, tags:['聊天生图'], created_at:new Date(),
  };
  const adapter: ObjectStorage = {
    provider:'oss',location:'test-oss',
    // 模拟从云存储读取同一份密文。
    async readPrivate(key){assert.equal(key,photo.object_key);return Buffer.from(encryptAIKey(png.toString('base64'),`chat-photo:${id}`),'ascii');},
    // 诊断入口必须直接返回文件字节。
    async read(){assert.fail('unexpected redirect');},
    // 只读接口不写入文件。
    async put(){assert.fail('unexpected write');},
    // 只读接口不删除文件。
    async remove(){assert.fail('unexpected removal');},
  };
  app.addHook('preHandler', async request => { (request as typeof request & { admin: { id: string } }).admin = { id: owner }; });
  const pool = {
    // 模拟素材库与任务接口的数据库投影。
    async query(sql: string, values: unknown[]) {
      if(sql.includes('null::text as input'))return {rows:[]};
      if(sql.startsWith('insert into admin_audit_logs')){
        assert.deepEqual(values,[owner,'ai.client-photo.diagnostics.read',taskId]);
        return {rows:[]};
      }
      if(sql.includes('t.admin_user_id is distinct from $2')){
        assert.match(sql,/input->>'prompt'/);
        assert.deepEqual(values.slice(0,2),[taskId,owner]);
        const result={upstreamRequests:{submission:{body:{positive_prompt:'傍晚的海边'}}},upstreamResponses:{result:{status:2,out_data:['https://example.com/generated.png']}}};
        return {rows:[{id:taskId,kind:'client-photo',status:'completed',prompt:'傍晚的海边',hasPhoto:true,result}]};
      }
      if(sql.startsWith('select p.id,p.provider')){
        assert.deepEqual(values,[taskId]);
        assert.match(sql,/p.task_id=t.id and p.status='ready'/);
        return {rows:[photo]};
      }
      if (sql.startsWith('select *')) {
        assert.ok(sql.includes("owner_admin_id=$2 and status in ('ready','draft')"));
        assert.deepEqual(values, [id, owner]);
        return { rows: sql.includes("or (status='chat-private'") ? [photo] : [] };
      }
      assert.equal(values[0], owner);
      assert.ok(sql.includes('owner_admin_id=$1'));
      const listed = sql.includes("or status='chat-private'");
      if (sql.startsWith('select count')) return { rows: [{ total: listed ? 1 : 0 }] };
      if (!listed) {
        assert.ok(sql.includes("status='ready'"));
        return { rows: [] };
      }
      return { rows: [photo] };
    },
  } as unknown as pg.Pool;
  const storage={active:adapter,adapters:new Map([['oss',adapter]])};
  registerFileRoutes(app, pool, storage);
  registerAIRoutes(app, pool, storage);
  try {
    const response = await app.inject('/files?includeChatPhotos=1');
    assert.equal(response.statusCode, 200);
    const { data: [file], pagination } = response.json();
    assert.equal(pagination.total, 1);
    assert.equal(file.path, `/api/admin/v1/files/${id}/content`);
    assert.equal(file.privateChat, true);
    assert.equal(file.posterPath, null);
    assert.equal(file.width, 1);
    assert.equal(file.height, 1);
    assert.ok(!response.body.includes('chat-private/object.bin'));
    assert.deepEqual((await app.inject('/files')).json().data, []);
    const detail = await app.inject(`/ai/tasks/${taskId}`);
    assert.equal(detail.statusCode, 200);
    assert.equal(detail.json().data.prompt, '傍晚的海边');
    assert.equal(detail.json().data.hasPhoto, true);
    assert.equal(detail.json().data.payloadVisible,true);
    assert.equal(detail.json().data.result.upstreamRequests.submission.body.positive_prompt,'傍晚的海边');
    assert.deepEqual(detail.json().data.result.upstreamResponses.result.out_data,['https://example.com/generated.png']);
    for(const url of [`/files/${id}/content`,`/ai/tasks/${taskId}/photo`]){
      const original=await app.inject(url);
      assert.equal(original.statusCode,200);
      assert.equal(original.headers['cache-control'],'private, no-store');
      assert.deepEqual(original.rawPayload,png);
    }
  } finally {
    await app.close();
    if(previousKey===undefined)delete process.env.AI_SECRETS_KEY;
    else process.env.AI_SECRETS_KEY=previousKey;
  }
});

test('resource tags validate input and atomically enforce ownership and version', async () => {
  const app = Fastify();
  const id = '989f712a-3695-4724-9e91-8dc0176ae119';
  app.addHook('preHandler', async request => { (request as typeof request & { admin: { id: string } }).admin = { id: 'tag-owner' }; });
  let calls = 0;
  const pool = {
    // 用原子更新替身验证资源归属和并发版本，不访问真实数据库。
    async query(sql: string, values: unknown[]) {
      calls++;
      assert.ok(sql.includes('owner_admin_id=$3'));
      assert.ok(sql.includes('coalesce(version,1)=$4'));
      assert.deepEqual(values, [JSON.stringify(['封面', '日常']), id, 'tag-owner', 1]);
      return { rows: calls === 1 ? [{ tags: ['封面', '日常'], version: 2 }] : [] };
    },
  } as unknown as pg.Pool;
  registerFileRoutes(app, pool, { active: {} as ObjectStorage, adapters: new Map() });
  try {
    const payload = { tags: [' 封面 ', '日常', '封面'], version: 1 };
    const response = await app.inject({ method: 'POST', url: `/files/${id}/tags`, payload });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json().data, { tags: ['封面', '日常'], version: 2 });
    const conflict = await app.inject({ method: 'POST', url: `/files/${id}/tags`, payload });
    assert.equal(conflict.statusCode, 409);
    for (const invalid of [{ tags: [''], version: 1 }, { tags: ['x'.repeat(21)], version: 1 }, { tags: Array(11).fill('tag'), version: 1 }, { tags: [], version: 0 }, { ...payload, ownerId: 'other' }]) {
      assert.equal((await app.inject({ method: 'POST', url: `/files/${id}/tags`, payload: invalid })).statusCode, 400);
    }
    assert.equal(calls, 2);
  } finally { await app.close(); }
});


test('FRWI callback only wakes a verified lookup and ignores supplied completion status and image URLs', async () => {
  const app=Fastify();const id='30fe99cf-47aa-47c0-913b-d0e8b4bcb04a';let queries=0;let notifications=0;let admissions=0;
  const pool={
    // 回调不得修改任务终态，也不根据外部地址下载图片。
    async query(sql:string,values:unknown[]){queries++;assert.ok(sql.startsWith('select id'));assert.ok(sql.includes("kind in ('image','image-edit','video','client-photo') and status='running'"));assert.deepEqual(values,[id]);return {rows:[{id}]};},
  } as unknown as pg.Pool;
  const redis={
    // 同一任务十秒内重复通知只允许一次唤醒。
    async set(key:string,_value:string,expiry:string,seconds:number,flag:string){assert.equal(key,'aip:ai:frwi-notify:'+id);assert.deepEqual([expiry,seconds,flag],['EX',10,'NX']);return admissions++===0?'OK':null;},
    // 通知只包含业务 ID，不携带外部提供的图片或状态。
    async publish(channel:string,value:string){assert.equal(channel,'aip:ai:frwi-wake');assert.equal(value,id);notifications++;return 1;},
    // 关闭接口测试使用的内存连接。
    disconnect(){},
  };
  registerFRWINotifications(app,pool,()=>redis as unknown as ReturnType<typeof import('../src/infrastructure/queue.js').createQueueConnection>);
  try{
    for(let index=0;index<2;index++)assert.equal((await app.inject({method:'POST',url:'/api/v1/ai/frwi/notifications',payload:{task_id:id,status:2,out_data:['http://127.0.0.1/private'],hash_key:'do-not-use',sign:'forged'}})).statusCode,200);
    assert.equal(queries,2);assert.equal(notifications,1);
    assert.equal((await app.inject({method:'POST',url:'/api/v1/ai/frwi/notifications',payload:{task_id:'invalid'}})).statusCode,400);
    assert.equal(queries,2);
  }finally{await app.close();}
});

test('image configuration does not expose FRWI keys and invalid image tasks never access dependencies', async()=>{
  const app=Fastify();let calls=0;
  const pool={
    // 返回隔离的图片设置与凭据掩码，禁止读取密文。
    async query(sql:string,values?:unknown[]){calls++;if(sql.startsWith('select count'))return {rows:[{waiting:0,running:0}]};if(sql.includes('from ai_settings where id=$1')&&values?.[0]==='image')return {rows:[{version:2,models:[{id:'frwi-one',provider:'frwi',model:'ponyxlv2',enabled:true}]}]};if(sql==="select result from ai_provider_balances where provider='frwi'")return {rows:[]};assert.ok(sql.startsWith('select key_hint,version'));assert.deepEqual(values,['frwi:frwi-one']);return {rows:[{key_hint:'test',version:1}]};},
  } as unknown as pg.Pool;
  registerAIRoutes(app,pool);
  try{
    const response=await app.inject('/ai/images');assert.equal(response.statusCode,200);assert.equal(response.json().data.models[0].configured,true);assert.equal(response.json().data.limits.extraConcurrency,5);assert.equal(response.json().data.models[0].keyHint,'••••test');assert.equal(response.json().data.models[0].key,undefined);
    const before=calls;
    for(const payload of [{id:'bad',kind:'image',prompt:'portrait'},{id:'989f712a-3695-4724-9e91-8dc0176ae119',kind:'image',prompt:'portrait',width:100},{id:'989f712a-3695-4724-9e91-8dc0176ae119',kind:'image',prompt:'portrait',endpoint:'http://127.0.0.1'}])assert.equal((await app.inject({method:'POST',url:'/ai/tasks',payload})).statusCode,400);
    assert.equal(calls,before);
  }finally{await app.close();}
});


test('model balance API uses isolated provider keys, preserves units and queries repeated keys once',async()=>{
  const app=Fastify();let fetches=0;const keyReads:string[]=[];const cache=new Map<string,unknown>();
  const pool={
    // 提供独立模型及脱敏状态，不读取真实数据库和密钥。
    async query(sql:string,values:unknown[]=[]){if(sql.startsWith('select id,balance_result'))return {rows:(values[0] as string[]).map(id=>({id,balance_result:cache.get(id)??null}))};if(sql.startsWith('update ai_connections set balance_lease_token'))return {rows:[{id:values[1]}]};if(sql.startsWith('update ai_connections set balance_result')){cache.set(String(values[1]),JSON.parse(String(values[0])));return {rows:[]};}if(sql.includes('from ai_settings'))return {rows:[{version:1,models:[{id:'open',provider:'openai',model:'gpt-5-mini',enabled:true},{id:'deep-one',provider:'deepseek',model:'deepseek-flash',enabled:true},{id:'deep-two',provider:'deepseek',model:'deepseek-v4-pro',enabled:true}]}]};return {rows:[{id:'openai:open',key_hint:'test',version:1},{id:'deepseek:deep-one',key_hint:'test',version:1},{id:'deepseek:deep-two',key_hint:'test',version:1}]};},
  } as unknown as pg.Pool;
  const transport:typeof fetch=async(input,init)=>{fetches++;assert.equal(String(input),'https://api.deepseek.com/user/balance');assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer isolated-test-key');return new Response(JSON.stringify({is_available:true,balance_infos:[{currency:'CNY',total_balance:'123.45',granted_balance:'3.45',topped_up_balance:'120.00'}]}),{status:200});};
  registerBalanceRoutes(app,pool,{
    // 验证余额只使用当前供应商的独立通道 Key。
    async readKey(_pool,id,provider){assert.equal(provider,'deepseek');keyReads.push(id);return 'isolated-test-key';},
    // 在真实余额解析前替换外部 HTTP 传输。
    async query(provider,key){return queryProviderBalance(provider,key,transport);},
  });
  try{const initial=await app.inject('/ai/balances?kind=chat');assert.equal(initial.json().data[1].status,'pending');assert.equal(fetches,0);assert.equal(keyReads.length,0);const response=await app.inject({method:'POST',url:'/ai/balances/refresh',payload:{kind:'chat'}});assert.equal(response.statusCode,200);assert.equal(response.headers['cache-control'],'private, no-store');const data=response.json().data;assert.equal(data[0].status,'unsupported');assert.deepEqual(data[0].amounts,[]);assert.equal(data[1].amounts[0].currency,'CNY');assert.equal(data[1].amounts[0].total,'123.45');assert.equal(data[1].amounts[0].toppedUp,'120.00');assert.equal(fetches,1);const cached=await app.inject('/ai/balances?kind=chat');assert.equal(cached.json().data[1].amounts[0].total,'123.45');assert.equal(fetches,1);assert.deepEqual(keyReads.sort(),['deep-one','deep-two']);assert.equal(response.body.includes('isolated-test-key'),false);assert.equal((await app.inject('/ai/balances?kind=other')).statusCode,400);}finally{await app.close();}
});

test('FRWI balances keep point units and show unreadable responses as errors rather than zero',async()=>{
  const app=Fastify();let mode='valid';let fetches=0;const cache=new Map<string,unknown>();
  const pool={
    // 提供 FRWI 图片配置和 Key 状态。
    async query(sql:string,values:unknown[]=[]){if(sql.startsWith('select result from ai_provider_balances'))return {rows:[{result:cache.get('frwi')??null}]};if(sql.startsWith('update ai_provider_balances set lease_token'))return {rows:[{provider:'frwi'}]};if(sql.startsWith('update ai_provider_balances set result')){cache.set('frwi',JSON.parse(String(values[0])));return {rows:[]};}if(sql.startsWith('select id,balance_result'))return {rows:(values[0] as string[]).map(id=>({id,balance_result:cache.get(id)??null}))};if(sql.startsWith('update ai_connections set balance_lease_token'))return {rows:[{id:values[1]}]};if(sql.startsWith('update ai_connections set balance_result')){cache.set(String(values[1]),JSON.parse(String(values[0])));return {rows:[]};}if(sql.includes('from ai_settings'))return {rows:[{version:1,models:[{id:'frwi-image',provider:'frwi',model:'ponyxlv2',enabled:true}]}]};return {rows:[{key_hint:'test',version:1}]};},
  } as unknown as pg.Pool;
  const transport:typeof fetch=async(input,init)=>{fetches++;assert.ok(String(input).endsWith('/api/public/frwapi/v1/balance'));assert.equal(new Headers(init?.headers).get('X-Api-Key'),'frwi-test-key');return mode==='valid'?new Response(JSON.stringify({success:true,data:{creditsTotal:8000,creditsUsed:3000,creditsRemaining:5000,callLimit:0,callCount:2}})):mode==='unauthorized'?new Response('{}',{status:401}):new Response(JSON.stringify({unrelated:10}));};
  registerBalanceRoutes(app,pool,{
    // 不读取真实 FRWI Key。
    async readKey(_pool,id,provider){assert.equal(id,'frwi-image');assert.equal(provider,'frwi');return 'frwi-test-key';},
    // 隔离供应商网络但保留真实解析与错误映射。
    async query(provider,key){return queryProviderBalance(provider,key,transport);},
  });
  try{const success=(await app.inject({method:'POST',url:'/ai/balances/refresh',payload:{kind:'image'}})).json().data[0];assert.equal(success.status,'available');assert.deepEqual(success.amounts,[{currency:'POINTS',total:'5000'}]);const shared=(await app.inject('/ai/balances?kind=image-edit')).json().data[0];assert.deepEqual(shared.amounts,success.amounts);assert.equal(shared.checkedAt,success.checkedAt);assert.equal(fetches,1);mode='unknown';const unknown=(await app.inject({method:'POST',url:'/ai/balances/refresh',payload:{kind:'image'}})).json().data[0];assert.equal(unknown.status,'failed');assert.deepEqual(unknown.amounts,[]);assert.ok(unknown.message.includes('格式'));mode='unauthorized';assert.ok((await app.inject({method:'POST',url:'/ai/balances/refresh',payload:{kind:'image'}})).json().data[0].message.includes('鉴权失败'));}finally{await app.close();}
});

test('client JWTs renew and password changes replace the current session while revoking old sessions', async () => {
  const id = '22700668-d521-41a9-ad4c-226f2ff81fab';
  const account = { id,email:'client@example.invalid',nickname:'小林',avatarUrl:null,gender:'女',emailVerified:false,
    language:'ja',languageRevision:4 };
  const password = 'local-test-password';
  const salt = 'isolated-test-salt';
  let passwordHash = salt+':'+scryptSync(password,salt,64).toString('hex');
  const sessions: { id:unknown; token:unknown; refresh:unknown; fingerprint:unknown; revoked:boolean }[] = [];
  let enabled = true;
  let reads = 0;
  const hash = (text:string) => createHash('sha256').update(text).digest('hex');
  const db = {
    // 在内存中模拟持久会话，验证实际 HTTP 接口发放及续签凭据。
    async query(sql:string, args:unknown[] = []) {
      const query = sql.trim();
      if (query.startsWith('select') && query.includes('u.email=$1')) return {rows:[{...account,status:'active',password_hash:passwordHash}]};
      if (query.startsWith('update users set last_login')) return {rows:[{language:account.language,languageRevision:account.languageRevision}]};
      if (query.startsWith('insert into user_sessions')) {
        assert.equal(args[1],id);
        assert.equal(args[2],hash(String(args[0])));
        assert.equal(args[4],hash(passwordHash));
        assert.equal(args[5],31536000);
        sessions.push({id:args[0],token:args[2],refresh:args[3],fingerprint:args[4],revoked:false});
      } else if (query.startsWith('update user_sessions s set revoked_at')) {
        for (const session of sessions) if (args[0]===session.token || args[3]===session.refresh) session.revoked=true;
      } else if (query.startsWith('update users set password_hash')) {
        assert.equal(args[0], id);
        passwordHash = String(args[1]);
        return { rowCount: 1 };
      } else if (query.startsWith('update user_sessions set revoked_at')) {
        assert.deepEqual(args, [id]);
        for (const session of sessions) session.revoked = true;
      } else if (query.includes('from user_sessions') || query.startsWith('update user_sessions s set expires_at')) {
        reads++;
        assert.match(sql,/s\.password_fingerprint=encode\(sha256/);
        assert.match(sql,/s\.revoked_at is null/);
        const refreshing = query.startsWith('update user_sessions');
        const session = sessions.find(candidate => refreshing ? args[0]===candidate.refresh
          : args[0]===candidate.token && args[1]===id && args[2]===candidate.id);
        if (!session || session.revoked || !enabled || session.fingerprint!==hash(passwordHash)) return {rows:[]};
        if (refreshing) return {rows:[{...account,sessionId:session.id}]};
        return {rows:[query.startsWith('select u.id,u.password_hash') ? {id,password_hash:passwordHash} : account]};
      }
      return {rows:[]};
    },
    release() {},
  };
  const pool = {...db,connect:async()=>db} as unknown as pg.Pool;
  const app = buildApp({pool,webOrigin:'http://localhost:3002',check:async()=>({postgres:true,redis:true}),
    clientJwtKey:testClientJwtKey,clientAuthRateLimit:async()=>true});
  try {
    const base = '/api/v1/auth';
    const login = (value = password) => app.inject({url:base+'/login',method:'POST',headers:{language:'en'},payload:{email:account.email,password:value}});
    const response = await login();
    assert.equal(response.statusCode,200);
    assert.equal(response.json().data.language,'ja');
    const cookies = response.headers['set-cookie'];
    assert.ok(Array.isArray(cookies));
    const [access,refresh] = cookies;
    assert.match(access!,/HttpOnly; SameSite=Strict; Path=\/api\/v1; Max-Age=86400/);
    assert.match(refresh!,/HttpOnly; SameSite=Strict; Path=\/api\/v1\/auth; Max-Age=31536000/);
    const accessCookie=access!.split(';')[0]!;
    const renewCookie=refresh!.split(';')[0]!;
    const token=accessCookie.slice('aip_client_session='.length);
    const claims=decodeJwt(token);
    assert.equal(claims.sub,id);
    assert.equal(claims.exp!-claims.iat!,86400);
    assert.equal(hash(renewCookie.slice('aip_client_refresh='.length)),sessions[0]!.refresh);
    const me = (cookie:string) => app.inject({url:base+'/me',headers:{cookie}});
    const renew = (cookie=renewCookie) => app.inject({url:base+'/refresh',method:'POST',headers:{cookie}});
    assert.deepEqual((await me(accessCookie)).json().data,account);
    const beforeInvalid=reads;
    const forged=await new SignJWT(claims).setProtectedHeader({alg:'HS256',typ:'aip-client-session+jwt'}).sign(new Uint8Array(32).fill(8));
    const expired=await signClientJwt(testClientJwtKey,id,claims.jti!,claims.iat!-86401);
    assert.equal((await me('aip_client_session='+forged)).statusCode,401);
    assert.equal((await me('aip_client_session='+expired)).statusCode,401);
    assert.equal(reads,beforeInvalid);
    const refreshed=await renew(renewCookie+'; aip_client_session='+expired);
    assert.equal(refreshed.statusCode,200);
    assert.equal(refreshed.json().data.email,account.email);
    assert.equal((await renew()).statusCode,200);

    enabled=false;
    assert.equal((await me(accessCookie)).statusCode,401);
    assert.equal((await renew()).statusCode,401);
    enabled=true;
    passwordHash+='changed';
    assert.equal((await me(accessCookie)).statusCode,401);
    assert.equal((await renew()).statusCode,401);
    passwordHash=passwordHash.slice(0,-'changed'.length);

    const logout=await app.inject({url:base+'/logout',method:'POST',headers:{cookie:renewCookie}});
    assert.equal(logout.statusCode,200);
    assert.equal((logout.headers['set-cookie'] as string[]).filter(value=>value.includes('Max-Age=0')).length,2);
    assert.equal((await me(accessCookie)).statusCode,401);
    assert.equal((await renew()).statusCode,401);

    const newSession = await login();
    const [newAccess,newRefresh] = (newSession.headers['set-cookie'] as string[]).map(value=>value.split(';')[0]!);
    const otherSession = await login();
    const [otherAccess,otherRefresh] = (otherSession.headers['set-cookie'] as string[]).map(value=>value.split(';')[0]!);
    const replacement = 'Replaced-pass24';
    const change = (currentPassword: string, newPassword: string, cookie = newAccess, origin?: string) =>
      app.inject({url:base+'/password',method:'POST',headers:{cookie,...(origin ? {origin} : {})},payload:{currentPassword,newPassword}});
    assert.equal((await change(password,replacement,'')).statusCode,401);
    assert.equal((await change(password,replacement,newAccess,'https://other.example')).statusCode,403);
    assert.equal((await change(password,'too-short')).statusCode,400);
    assert.equal((await change('incorrect',replacement)).statusCode,400);
    assert.equal((await me(newAccess!)).statusCode,200);
    assert.equal((await me(otherAccess!)).statusCode,200);
    const changed = await change(password,replacement);
    assert.equal(changed.statusCode,200);
    assert.deepEqual(changed.json(),{data:true});
    const [changedAccess,changedRefresh] = changed.headers['set-cookie'] as string[];
    assert.match(changedAccess!,/HttpOnly; SameSite=Strict; Path=\/api\/v1; Max-Age=86400/);
    assert.match(changedRefresh!,/HttpOnly; SameSite=Strict; Path=\/api\/v1\/auth; Max-Age=31536000/);
    assert.deepEqual((await me(changedAccess!.split(';')[0]!)).json().data,account);
    assert.equal((await renew(changedRefresh!.split(';')[0]!)).statusCode,200);
    assert.equal((await me(newAccess!)).statusCode,401);
    assert.equal((await renew(newRefresh!)).statusCode,401);
    assert.equal((await me(otherAccess!)).statusCode,401);
    assert.equal((await renew(otherRefresh!)).statusCode,401);
    assert.equal((await login()).statusCode,401);
    assert.equal((await login(replacement)).statusCode,200);
  } finally { await app.close(); }
});

test('feedback saves return the new state and completed feedback rejects public messages', async () => {
  const user = '22700668-d521-41a9-ad4c-226f2ff81fab';
  const admin = '574af6ef-d162-4c34-a07b-c277c16383bd';
  const role = 'a231ecfb-37f0-410f-8ec4-be89146e1291';
  const id = '52831b18-c83e-4b32-994f-c99d3b59f470';
  const now = '2026-11-23T13:00:00.000Z';
  const notes: unknown[] = [];
  const notifications: (string | undefined)[][] = [];
  let status: UserFeedback['status'] = 'pending';
  let version = 1;
  let committed = false;
  let writes = 0;
  const db = {
    // 模拟反馈归属、事务提交、版本更新与留言写入。
    async query(sql: string, values: unknown[] = []) {
      const text = sql.trim();
      if (text.includes('from admin_sessions')) return { rows: [{ id: admin, role_ids: [role] }] };
      if (text.includes('from admin_roles')) return { rows: [{ code: 'operations', permissions: ['feedback.write'] }] };
      if (text.includes('from user_sessions')) return { rows: [{ id: user }] };
      if (text.startsWith('select status,version,user_id')) return { rows: [{ status, version, user_id: user }] };
      if (text.startsWith('select id from feedback where')) return { rows: values[0] === id && values[1] === user ? [{ id }] : [] };
      if (text.startsWith('update feedback set status=')) {
        assert.equal(values[3], version);
        status = values[0] as UserFeedback['status'];
        version++;
        return { rows: [{ id, status, version, updatedAt: now, closedAt: status === 'resolved' || status === 'closed' ? now : null }] };
      }
      if (text.startsWith('update feedback set updated_at')) {
        assert.match(text, /status in \('pending','processing'\)/);
        if (values[0] !== id || values[1] !== user || status === 'resolved' || status === 'closed') return { rowCount: 0 };
        version++;
        return { rowCount: 1, rows: [{ status, updatedAt: now }] };
      }
      if (text.startsWith('insert into feedback_entries')) {
        writes++;
        if (values[3] === 'note') notes.push(values[4]);
        return { rows: [{ id: values[0], kind: values[2], content: values[3], createdAt: now }] };
      }
      if (text === 'begin') committed = false;
      if (text === 'commit') committed = true;
      return { rows: [] };
    },
    // 提供事务客户端替身。
    async connect() { return db; },
    // 释放事务客户端替身。
    release() {},
  };
  const app = buildApp({ pool: db as unknown as pg.Pool, webOrigin: 'http://localhost:3002',
    check: async () => ({ postgres:true, redis:true }), clientJwtKey:testClientJwtKey, clientAuthRateLimit:async()=>true,
    // 只在事务提交后接收公开通知。
    notifyClientFeedback: (...ids) => { assert.ok(committed); notifications.push(ids); },
  });
  const handle = (target: UserFeedback['status'], reply = '', note = '') => app.inject({
    method: 'POST', url: '/api/admin/v1/feedback/' + id + '/handle',
    headers: { cookie: 'aip_admin_session=' + 'a'.repeat(64) }, payload: { version, status: target, reply, note },
  });
  const reply = (feedbackId = id) => app.inject({
    method: 'POST', url: '/api/v1/feedback/' + feedbackId + '/replies',
    headers: { cookie: 'aip_client_session=' + 'a'.repeat(64) }, payload: { content:'补充说明' },
  });
  try {
    const processing = await handle('processing');
    assert.equal(processing.statusCode, 200, processing.body);
    assert.deepEqual(processing.json().data, { id, status:'processing', version:2, updatedAt:now, closedAt:null });
    assert.deepEqual(notifications.splice(0), [[user, id, undefined]]);
    assert.equal((await reply()).statusCode, 201);
    assert.equal((await reply(admin)).statusCode, 404);

    assert.equal((await handle('resolved', '已处理')).statusCode, 200);
    assert.equal(notifications.length, 1);
    assert.equal(typeof notifications[0]![2], 'string');
    notifications.length = 0;
    for (const finished of ['resolved', 'closed'] as const) {
      if (finished === 'closed') {
        assert.equal((await handle('closed')).statusCode, 200);
        assert.deepEqual(notifications.splice(0), [[user, id, undefined]]);
      }
      const before = writes;
      assert.equal((await reply()).statusCode, 409);
      assert.equal((await handle(finished, '继续回复')).statusCode, 409);
      assert.equal(writes, before);
    }
    assert.equal((await handle('closed', '', '内部备注')).statusCode, 200);
    assert.deepEqual(notes, ['内部备注']);
    assert.equal(notifications.length, 0);
    assert.equal((await handle('processing')).statusCode, 200);
    assert.equal((await reply()).statusCode, 201);
  } finally { await app.close(); }
});

test('client socket requires a same-origin request and a valid client session', async () => {
  let sessionReads = 0;
  const pool = {
    // 以会话查询代替真实数据库，确保跨站请求在鉴权查询前拒绝。
    async query(sql: string) {
      assert.match(sql, /from user_sessions/);
      sessionReads++;
      return { rows: [] };
    },
  } as unknown as pg.Pool;
  const app = buildApp({ pool, webOrigin:'http://localhost:3002', check:async()=>({postgres:true,redis:true}),
    clientJwtKey:testClientJwtKey,clientAuthRateLimit:async()=>true, clientChatQueueUrl:'redis://127.0.0.1:1' });
  try {
    const headers = { host:'localhost:3002', connection:'upgrade', upgrade:'websocket' };
    const url = '/api/v1/ws';
    assert.equal((await app.inject({url,headers:{...headers,origin:'https://other.invalid',cookie:'aip_client_session='+'a'.repeat(64)}})).statusCode,403);
    const rejected = await app.inject({url,headers:{...headers,origin:'http://localhost:3002'}});
    assert.equal(rejected.statusCode,401);
    assert.equal(rejected.headers['cache-control'],'private, no-store');
    assert.equal(sessionReads,0);
    assert.equal((await app.inject({url,headers:{...headers,origin:'http://localhost:3002',cookie:'aip_client_session='+'a'.repeat(64)}})).statusCode,401);
    assert.equal(sessionReads,1);
  } finally { await app.close(); }
});

test('client chat history scopes reads to its account and pages by message ID with a 50-message limit', async () => {
  const id = '4529b736-c76c-46ff-9c49-5f0446aa5ec2';
  const userId = '22700668-d521-41a9-ad4c-226f2ff81fab';
  const conversationId = '04735d4c-4890-41da-9f93-2d3b18b97dbb';
  const beforeMessageId = '38aabe79-1b63-42cc-9d56-5af380bd3656';
  const sentAt = '2026-11-21T06:12:34.924165+00:00';
  const resourceDomain = 'https://resources.example.com';
  let historyReads = 0;
  let presenceReads=0;
  const pool = {
    // 用隔离数据验证归属和翻页参数，避免连接真实数据库和模型。
    async query(sql: string, values: unknown[]) {
      if (sql.includes('from user_sessions')) return { rows: [{ id: userId }] };
      if (sql.startsWith('select v.id,v.is_private from chat_conversations')) {
        assert.deepEqual(values, [userId, id]);
        assert.match(sql,/normal\.private_mode/);
        return { rows: [{ id: conversationId,is_private:false }] };
      }
      assert.ok(sql.includes('m.visible_at<=now()'));
      assert.ok(sql.includes('m.visible_at as "visibleAt"'));
      assert.ok(sql.includes('anchor.conversation_id=$1'));
      assert.ok(!sql.includes('published_data') && !sql.includes('retryable_message_id'));
      const forward=historyReads===2;
      const order=forward?'asc':'desc';
      assert.ok(sql.includes(`order by visible_at ${order},id ${order} limit $3`));
      assert.match(sql, /'playbackUrl'.*vm\.object_key like 'chat\/voice\/%'/);
      assert.match(sql, /voice_task\.id=vm\.task_id/);
      assert.ok(sql.includes("voice_task.estimated_duration_ms"));
      assert.match(sql, /photo_task\.id=p\.task_id/);
      assert.match(sql, /photo_task\.estimated_duration_ms.*as "photoGeneration"/);
      assert.deepEqual(values, [conversationId, historyReads === 0 ? null : beforeMessageId, 50, resourceDomain]);
      historyReads++;
      const cursor = values[1] === null || forward ? beforeMessageId : null;
      const messages = [{ id: 'a', role: 'user', type:'text', text: '你好', visibleAt: sentAt },
        { id: 'b', role: 'assistant', type:'image', text:'照片', visibleAt: sentAt, photo:'pending',
          photoGeneration:{ submittedAt:sentAt, estimatedDurationMs:45000 } },
        { id:'c', role:'assistant', type:'audio', text:'', visibleAt:sentAt, voice:{ status:'pending',generation:{submittedAt:sentAt,estimatedDurationMs:87000} } }];
      return { rows: [{ pageEdge: cursor, messages }] };
    },
  } as unknown as pg.Pool;
  const app = buildApp({ pool, resourceDomain, webOrigin: 'http://localhost:3002', check: async () => ({ postgres: true, redis: true }),
    clientJwtKey:testClientJwtKey,clientAuthRateLimit: async () => true, clientChatQueueUrl: 'redis://127.0.0.1:1', clientChatOnline: async () => {presenceReads++;return true;} });
  try {
    const url = '/api/v1/chat/' + id;
    assert.equal((await app.inject(url)).statusCode, 401);
    const headers = { cookie: 'aip_client_session=' + 'a'.repeat(64) };
    assert.equal((await app.inject({ url: url + '?before=0', headers })).statusCode, 400);
    assert.equal((await app.inject({ url: url + '?before='+beforeMessageId+'&after='+beforeMessageId, headers })).statusCode, 400);
    const result = await app.inject({ url, headers });
    assert.equal(result.statusCode, 200);
    assert.equal(result.json().data.messages[0].text, '你好');
    assert.equal(result.json().data.messages[0].visibleAt, sentAt);
    assert.deepEqual(result.json().data.messages[1].photoGeneration,{submittedAt:sentAt,estimatedDurationMs:45000});
    assert.deepEqual(result.json().data.messages[2].voice.generation,{submittedAt:sentAt,estimatedDurationMs:87000});
    assert.equal(result.json().data.beforeMessageId, beforeMessageId);
    assert.deepEqual(Object.keys(result.json().data).sort(),['beforeMessageId','messages','privateMode']);
    assert.equal(result.json().data.privateMode,false);
    const restored = await app.inject({ url: url + '?before=' + beforeMessageId, headers });
    assert.equal(restored.statusCode, 200);
    assert.equal(restored.json().data.beforeMessageId, null);
    const caughtUp=await app.inject({url:url+'?after='+beforeMessageId,headers});
    assert.equal(caughtUp.statusCode,200);
    assert.deepEqual(Object.keys(caughtUp.json().data).sort(),['messages','nextAfterMessageId','privateMode']);
    assert.equal(caughtUp.json().data.nextAfterMessageId,beforeMessageId);
    assert.equal(historyReads, 3);
    assert.equal(presenceReads,0);
  } finally { await app.close(); }
});

test('opening a client chat saves one empty conversation even while the worker is offline', async () => {
  const userId = randomUUID();
  const characterId = randomUUID();
  let conversationId: string | null = null;
  const db = {
    // 模拟会话创建和读取，角色离线时不访问开场任务。
    async query(text:string, values:unknown[] = []) {
      const sql = text.trim();
      if (sql.includes('from user_sessions')) return {rows:[{id:userId}]};
      if (sql.startsWith('select v.id as conversation_id')) {
        assert.deepEqual(values,[userId,characterId]);
        return {rows:[{conversation_id:conversationId,name:'测试角色',is_private:false}]};
      }
      if (sql.startsWith('insert into chat_conversations')) {
        assert.equal(conversationId,null);
        assert.deepEqual(values.slice(1),[userId,characterId,'测试角色']);
        conversationId=String(values[0]);
      } else if (sql.includes('as last_text')) {
        return {rows:conversationId?[{character_id:characterId,name:'测试角色',published:true,cover:null,last_text:null,unread_count:0}]:[]};
      } else {
        assert.match(sql,/^(?:begin|commit|rollback|select pg_advisory_xact_lock)/);
      }
      return {rows:[]};
    },
    // 提供隔离的事务客户端。
    async connect() { return db; },
    // 结束模拟事务客户端。
    release() {},
  };
  const app=buildApp({pool:db as unknown as pg.Pool,webOrigin:'http://localhost:3002',
    check:async()=>({postgres:true,redis:true}),clientJwtKey:testClientJwtKey,clientAuthRateLimit:async()=>true,
    clientChatQueueUrl:'redis://127.0.0.1:1',clientChatOnline:async()=>false});
  const headers={cookie:'aip_client_session='+'a'.repeat(64)};
  try {
    for (let i=0;i<2;i++) {
      const response=await app.inject({method:'POST',url:'/api/v1/chat/'+characterId+'/open',headers});
      assert.equal(response.statusCode,200,response.body);
      assert.deepEqual(response.json(),{data:{opened:true}});
    }
    const list=await app.inject({url:'/api/v1/chat',headers});
    assert.equal(list.statusCode,200,list.body);
    const [chat]=list.json().data;
    assert.equal(chat.characterId,characterId);
    assert.equal(chat.lastText,null);
    assert.equal(chat.unreadCount,0);
  } finally { await app.close(); }
});

test('client photo APIs hide preset prompts, omit the status endpoint and scope downloads to the session', async () => {
  const userId='22700668-d521-41a9-ad4c-226f2ff81fab';
  const characterId='4529b736-c76c-46ff-9c49-5f0446aa5ec2';
  const photoId='30fe99cf-47aa-47c0-913b-d0e8b4bcb04a';
  const presetId='285cdb37-26ee-48e8-965b-e886aee405be';
  let contentReads=0;
  let highest=2999;
  let referenceReads=0;
  const pool={
    // 隔离账号与文件数据，校验输入校验失败不会读取照片对象。
    async query(sql:string,values:unknown[]=[]){
      if(sql.includes('from user_sessions'))return {rows:[{id:userId}]};
      if(sql.includes('as highest from characters')){
        assert.deepEqual(values,[characterId,userId]);
        return {rows:[{highest}]};
      }
      if(sql.includes("where id='chat-photo'")){
        return {rows:[{version:2,runtime:{cost:3,presets:[{id:presetId,name:'街头照',description:'傍晚全身照',prompt:'服务端内部提示词'}]}}]};
      }
      if(sql.includes('select ref.id from uploaded_files ref')){
        assert.deepEqual(values,[characterId]);
        assert.match(sql,/ref\.id in \(.*photoReferenceFileId.*coverFileId/);
        assert.match(sql,/order by .*photoReferenceFileId/);
        referenceReads++;
        return {rowCount:1,rows:[{}]};
      }
      if(sql.includes('select * from ai_settings where id=$1')){
        assert.deepEqual(values,['image-edit']);
        return {rows:[{models:[{id:'img-edit',enabled:true}]}]};
      }
      if(sql.includes('select key_hint,version from ai_connections')){
        assert.deepEqual(values,['frwi:img-edit']);
        return {rows:[{key_hint:'test',version:1}]};
      }
      assert.match(sql,/id=\$1 and user_id=\$2 and status='ready'/);
      assert.deepEqual(values,[photoId,userId]);
      contentReads++;
      return {rows:[]};
    },
  } as unknown as pg.Pool;
  const app=buildApp({pool,webOrigin:'http://localhost:3002',check:async()=>({postgres:true,redis:true}),
    clientJwtKey:testClientJwtKey,clientAuthRateLimit:async()=>true,clientChatQueueUrl:'redis://127.0.0.1:1'});
  const headers={cookie:'aip_client_session='+'a'.repeat(64)};
  const photos='/api/v1/chat/'+characterId+'/photos';
  const content='/api/v1/album/'+photoId+'/content';
  const previousDomain=process.env.RESOURCE_DOMAIN;
  try{
    assert.equal((await app.inject(content)).statusCode,401);
    const offer=await app.inject({url:photos+'/offer',headers});
    assert.equal(offer.statusCode,200);
    assert.deepEqual(offer.json().data,{version:2,cost:3,eligible:false,available:false,
      presets:[{id:presetId,name:'街头照',description:'傍晚全身照'}]});
    assert.equal(referenceReads,0);
    highest=3000;
    process.env.RESOURCE_DOMAIN='https://resources.example.test';
    const unlocked=await app.inject({url:photos+'/offer',headers});
    assert.equal(unlocked.statusCode,200,unlocked.body);
    assert.equal(unlocked.json().data.eligible,true);
    assert.equal(unlocked.json().data.available,true);
    assert.equal(referenceReads,1);
    assert.equal((await app.inject({url:photos+'/states?ids='+photoId,headers})).statusCode,404);
    assert.equal((await app.inject({url:content+'?download=other',headers})).statusCode,400);
    const denied=await app.inject({url:content+'?download=1',headers});
    assert.equal(denied.statusCode,404);
    assert.equal(denied.headers['cache-control'],'private, no-store');
    assert.equal(contentReads,1);
    assert.equal((await app.inject({method:'POST',url:photos,headers,payload:{requestId:photoId,version:2,
      selection:{kind:'custom',description:' ',imageUrls:['https://example.test/a.png']}}})).statusCode,400);
  }finally{
    if(previousDomain===undefined)delete process.env.RESOURCE_DOMAIN;
    else process.env.RESOURCE_DOMAIN=previousDomain;
    await app.close();
  }
});

test('client chat accepts idempotent replay at the pending limit and blocks a new message', async () => {
  const characterId = '4529b736-c76c-46ff-9c49-5f0446aa5ec2';
  const messageId = '26a49919-00cd-4b5d-b0ef-796de31890cd';
  const text = '  你好\n再聊一会  ';
  let lookups = 0;
  const pool = {
    // 模拟已提交消息的数据库读取，无需连接 Redis 或供应商。
    async query(sql: string) {
      assert.ok(sql.includes('from user_sessions'));
      return { rows: [{ id: 'client-user' }] };
    },
    // 模拟同一条消息的幂等重试事务。
    async connect() {
      return {
        async query(sql: string, values: unknown[]) {
          if (sql.includes('as pending_reply_count') && sql.includes('from chat_conversations v')) {
            return { rows: [{ id: 'conversation', pending_reply_count: 4 }] };
          }
          if (sql.startsWith('select task_id,role,text,to_json(visible_at)')) {
            assert.equal(values[1], 'conversation');
            if (values[0] !== messageId) return { rows: [] };
            lookups++;
            return { rows: [{ task_id: null, role: 'user', type: 'text', text }] };
          }
          if (sql.includes("published_data->>'name'")) return { rows: [{ name: '林间' }] };
          if (sql==='select id from characters where id=$1 for share' || sql==='select id from chat_conversations where id=$1 for update') return {rows:[{id:values[0]}]};
          assert.ok(!sql.includes('ai-admission:chat'));
          assert.ok(['begin', 'commit', 'rollback'].includes(sql) || sql.includes('pg_advisory_xact_lock'));
          return { rows: [] };
        },
        release() {},
      };
    },
  } as unknown as pg.Pool;
  const app = buildApp({ pool, webOrigin: 'http://localhost:3002', check: async () => ({ postgres: true, redis: true }),
    clientJwtKey:testClientJwtKey,clientAuthRateLimit: async () => true, clientChatQueueUrl: 'redis://127.0.0.1:1',
    clientChatOnline: async () => { throw new Error('Presence unavailable'); } });
  try {
    const url = '/api/v1/chat/' + characterId + '/messages';
    const headers = { cookie: 'aip_client_session=' + 'a'.repeat(64) };
    const retry = await app.inject({ method: 'POST', url, headers, payload: { id: messageId, text } });
    assert.equal(retry.statusCode, 202);
    assert.equal(retry.json().data.message.text, text);
    assert.ok(!('turn' in retry.json().data.message) && !('part' in retry.json().data.message));
    assert.equal(retry.json().data.taskId, null);
    assert.equal(retry.json().data.online, false);
    assert.equal(retry.json().data.pendingReplyCount, 4);
    const limited = await app.inject({ method: 'POST', url, headers, payload: { id: '437e4a7f-1b59-4f42-b904-6341f0d87e29', text } });
    assert.equal(limited.statusCode, 409);
    assert.equal(limited.json().error.code, 'chatPendingLimit');
    assert.equal((await app.inject({ method: 'POST', url, headers, payload: { id: messageId, text: text.trim() } })).statusCode, 409);
    assert.equal((await app.inject({ method: 'POST', url, headers, payload: { id: messageId, text: ' \n ' } })).statusCode, 400);
    assert.equal(lookups, 2);
  } finally { await app.close(); }
});

test('client voice messages require a transcript and restrict recorded audio to its owner', async () => {
  const user='22700668-d521-41a9-ad4c-226f2ff81fab';
  const other='4529b736-c76c-46ff-9c49-5f0446aa5ec2';
  const id='26a49919-00cd-4b5d-b0ef-796de31890cd';
  const wav=Buffer.alloc(44+32000);
  wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);
  wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);
  wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
  let reads=0,lookups=0,actor=user;
  let newRecording=false,conversationLocked=false,uploadedKey='',removedKey='';
  let objectKey='chat-private/legacy.bin';
  const resourceDomain='https://resources.example.com';
  type StoredChatSettings={receive_voice:boolean;auto_unlock_voice:boolean;auto_unlock_image:boolean};
  const preferences=new Map<string,StoredChatSettings>();
  const storage:ObjectStorage={
    provider:'oss',location:'voice-test-storage',
    // 仅新录音允许上传，上传期间其他账号仍可取得聊天接纳锁。
    async put(key){assert.ok(newRecording);assert.equal(conversationLocked,false);uploadedKey=key;},
    // 记录发送未提交时清理的对象。
    async remove(key){removedKey=key;},
    // 播放接口通过私有读取取得密文。
    async read(){assert.fail('unexpected public read');},
    // 返回所有者可读取的测试密文。
    async readPrivate(){reads++;return Buffer.from(encryptAIKey(wav.toString('base64'),`chat-voice:${id}`),'ascii');},
  };
  const db={
    // 隔离账号、消息、偏好与文件关系查询。
    async query(sql:string,values:unknown[]=[]){
      if(sql.includes('from user_sessions'))return {rows:[{id:actor}]};
      if(sql.includes('select vm.provider')){
        assert.match(sql,/v.user_id=\$2.*vm.status='ready'.*m.visible_at<=now\(\)/);
        return {rows:values[1]===user?[{provider:'oss',location:storage.location,object_key:objectKey,mime_type:'audio/wav'}]:[]};
      }
      if(sql.startsWith('select receive_voice')){
        const saved=preferences.get(String(values[0]));
        return {rows:saved?[saved]:[]};
      }
      if(sql.startsWith('update user_preferences')||sql.startsWith('insert into user_preferences')){
        const account=String(values[0]);
        const saved=preferences.get(account);
        if(!saved&&sql.startsWith('update'))return {rowCount:0,rows:[]};
        const row={
          receive_voice:(values[1] as boolean|undefined)??saved?.receive_voice??true,
          auto_unlock_voice:(values[2] as boolean|undefined)??saved?.auto_unlock_voice??false,
          auto_unlock_image:(values[3] as boolean|undefined)??saved?.auto_unlock_image??false,
        };
        preferences.set(account,row);
        return {rowCount:1,rows:[row]};
      }
      if(sql.includes('as pending_reply_count')){lookups++;return {rows:[{id:'conversation',pending_reply_count:1}]};}
      if(sql.startsWith('select task_id,role,text'))return {rows:newRecording?[]:[{task_id:null,role:'user',text:'你好',type:'audio'}]};
      if(newRecording){
        assert.ok(!sql.includes('ai-admission:chat'));
        if(sql==='select id from characters where id=$1 for share')return {rows:[{id:other}]};
        if(sql==='select id from chat_conversations where id=$1 for update'){conversationLocked=true;return {rows:[{id:'conversation'}]};}
        if(sql.includes('as voice_allowed'))return {rows:uploadedKey?[]:[{name:'角色',voice_allowed:true}]};
        if(sql.includes('as "dailyLimit"'))return {rows:[{permanent:1}]};
        if(sql.startsWith('select 1 from chat_voices'))return {rowCount:0,rows:[]};
      }
      if(sql.startsWith('select duration_ms'))return {rows:[{duration_ms:1000,provider:'oss',object_key:objectKey}]};
      assert.ok(['begin','commit','rollback'].includes(sql)||sql.includes('pg_advisory_xact_lock'),sql);
      return {rows:[]};
    },
    // 使用同一替身模拟事务连接。
    async connect(){return db;},
    // 释放隔离测试的连接。
    release(){},
  };
  const app=Fastify();
  app.decorate('clientJwtKey',testClientJwtKey);
  app.register(async chat=>registerClientChat(chat,db as unknown as pg.Pool,async()=>true,'redis://127.0.0.1:1',
    {active:storage,adapters:new Map([['oss',storage]])},resourceDomain),{prefix:'/api/v1/chat'});
  const headers={cookie:'aip_client_session='+'a'.repeat(64)};
  const content=`/api/v1/chat/voice/${id}/content`;
  const settings='/api/v1/chat/settings';
  const submit=async(text:string)=>{
    const form=new FormData();form.set('id',id);form.set('text',text);form.set('durationMs','1000');
    form.set('recording',new Blob([wav],{type:'audio/wav'}),'sample.wav');
    const request=new Request('http://localhost',{method:'POST',body:form});
    return app.inject({method:'POST',url:`/api/v1/chat/${other}/messages`,payload:Buffer.from(await request.arrayBuffer()),
      headers:{...headers,'content-type':request.headers.get('content-type')!}});
  };
  try{
    assert.equal((await submit(' ')).statusCode,400);
    assert.equal(lookups,0);
    const retry=await submit('你好');
    assert.equal(retry.statusCode,202);
    assert.equal(retry.json().data.message.type,'audio');
    assert.deepEqual(retry.json().data.message.voice,{status:'ready',durationMs:1000});
    const defaults={receiveVoice:true,autoUnlockVoice:false,autoUnlockImage:false};
    assert.deepEqual((await app.inject({url:settings,headers})).json().data,defaults);
    const set=(payload: Record<string,unknown>)=>app.inject({method:'PUT',url:settings,headers,payload});
    assert.deepEqual((await set({receiveVoice:false})).json().data,{...defaults,receiveVoice:false});
    assert.deepEqual((await set({autoUnlockVoice:true})).json().data,{...defaults,receiveVoice:false,autoUnlockVoice:true});
    assert.deepEqual((await set({autoUnlockImage:true})).json().data,{receiveVoice:false,autoUnlockVoice:true,autoUnlockImage:true});
    assert.equal((await set({autoUnlockVoice:'true'})).statusCode,400);
    assert.equal((await set({})).statusCode,400);
    assert.deepEqual((await app.inject({url:settings,headers})).json().data,{receiveVoice:false,autoUnlockVoice:true,autoUnlockImage:true});
    const audio=await app.inject({url:content,headers:{...headers,range:'bytes=0-7'}});
    assert.equal(audio.statusCode,206);
    assert.deepEqual(audio.rawPayload,wav.subarray(0,8));
    objectKey='chat/voice/2958dee1-004b-42cc-9b16-b686f561a2c2.wav';
    const direct=await submit('你好');
    assert.equal(direct.statusCode,202);
    assert.equal(direct.json().data.message.voice.playbackUrl,`${resourceDomain}/${objectKey}`);
    newRecording=true;
    const unpublished=await submit('新录音');
    assert.equal(unpublished.statusCode,404,unpublished.body);
    assert.equal(unpublished.json().error.code,'chatUnavailable');
    assert.ok(conversationLocked && uploadedKey);
    assert.equal(removedKey,uploadedKey);
    newRecording=false;
    assert.equal((await app.inject({url:content,headers})).statusCode,404);
    actor=other;
    assert.deepEqual((await app.inject({url:settings,headers})).json().data,defaults);
    assert.equal((await app.inject({url:content,headers})).statusCode,404);
    assert.equal(reads,1);
  }finally{await app.close();}
});

test('companion upgrade enforces the affinity and ticket requirements and a repeat does not debit again', async () => {
  const user='22700668-d521-41a9-ad4c-226f2ff81fab';
  const character='4529b736-c76c-46ff-9c49-5f0446aa5ec2';
  let value=9999;
  let owner:string|null=null;
  let debits=0;
  const db={
    // 用隔离数据验证当前账号、角色和扣券条件。
    async query(sql:string,values:unknown[]=[]){
      if(sql.includes('from user_sessions'))return {rows:[{id:user}]};
      if(sql.includes('where c.private_owner_id=$1 order by c.id')){
        assert.deepEqual(values,[user,25,0,'zh-CN']);
        return {rows:[{character_id:character,published:true,private_role:true,name:'测试角色',cover:null,
          occupation:'教师',signature:'今天见。',listed:false}]};
      }
      if(sql.includes('for update of c for share of u')){
        assert.deepEqual(values,[character,user]);
        return {rows:[{private_owner_id:owner,published:true,value}]};
      }
      if(sql.startsWith('update user_asset_balances')){
        debits++;
        assert.deepEqual(values,[user]);
        assert.match(sql,/tickets=tickets-1.*tickets>=1/);
        return {rowCount:0,rows:[]};
      }
      assert.ok(['begin','commit','rollback'].includes(sql)||sql.includes('pg_advisory_xact_lock'),sql);
      return {rows:[]};
    },
    // 使用同一隔离连接验证事务分支。
    async connect(){return db;},
    // 释放隔离测试连接。
    release(){},
  };
  const app=buildApp({pool:db as unknown as pg.Pool,webOrigin:'http://localhost:3002',
    check:async()=>({postgres:true,redis:true}),clientJwtKey:testClientJwtKey,
    clientAuthRateLimit:async()=>true,clientChatQueueUrl:'redis://127.0.0.1:1'});
  const headers={cookie:'aip_client_session='+'a'.repeat(64)};
  const url='/api/v1/chat/'+character+'/companion';
  const confirm=()=>app.inject({method:'POST',url,headers,payload:{}});
  try{
    assert.equal((await app.inject('/api/v1/chat/companions')).statusCode,401);
    assert.equal((await confirm()).json().error.code,'companionAffinityLow');
    assert.equal(debits,0);
    value=10000;
    assert.equal((await confirm()).json().error.code,'companionTicketsLow');
    owner='00000000-0000-4000-8000-000000000001';
    assert.equal((await confirm()).json().error.code,'companionUnavailable');
    owner=user;
    const repeated=await confirm();
    assert.equal(repeated.statusCode,200);
    assert.deepEqual(repeated.json().data.affinity,{current:100,highest:100,stage:5,privateRole:true});
    assert.equal(debits,1);
    const list=await app.inject({url:'/api/v1/chat/companions',headers});
    assert.equal(list.statusCode,200);
    const {characterId,occupation,signature,listed}=list.json().data[0];
    assert.deepEqual({characterId,occupation,signature,listed},{characterId:character,occupation:'教师',signature:'今天见。',listed:false});
  } finally {await app.close();}
});

test('client chat does not expose reply stop or manual recovery actions', async () => {
  const characterId = '4529b736-c76c-46ff-9c49-5f0446aa5ec2';
  const messageId = '26a49919-00cd-4b5d-b0ef-796de31890cd';
  const pool = {
    // 旧操作地址不应进入数据库。
    async query() { assert.fail('Removed route must not access the database'); },
    // 旧操作地址不应打开事务。
    async connect() { assert.fail('Removed route must not open a transaction'); },
  } as unknown as pg.Pool;
  const app = buildApp({ pool, webOrigin: 'http://localhost:3002', check: async () => ({ postgres: true, redis: true }),
    clientJwtKey:testClientJwtKey,clientAuthRateLimit: async () => true, clientChatQueueUrl: 'redis://127.0.0.1:1' });
  try {
    for (const action of ['stop','retry']) {
      const response = await app.inject({
        method: 'POST', url: `/api/v1/chat/${characterId}/messages/${messageId}/${action}`,
        headers: { cookie: 'aip_client_session=' + 'a'.repeat(64) },
        payload: { requestId:'04735d4c-4890-41da-9f93-2d3b18b97dbb' },
      });
      assert.equal(response.statusCode, 404);
    }
  } finally { await app.close(); }
});

test('chat read receipts require an owned visible assistant message and never move backward', async () => {
  const userId = '22700668-d521-41a9-ad4c-226f2ff81fab';
  const characterId = '4529b736-c76c-46ff-9c49-5f0446aa5ec2';
  const messageId = '26a49919-00cd-4b5d-b0ef-796de31890cd';
  const readThrough={id:'71879a72-82b7-455e-a1a7-9ed04c055339',at:'2026-11-23T07:24:55.921245+00:00'};
  let owned = false;
  let updates = 0;
  const pool = {
    // 模拟权限范围及已读位置未推进的重复请求，不连接真实数据库或 Redis。
    async query(sql: string, values: unknown[]) {
      if (sql.includes('from user_sessions')) return { rows: [{ id:userId }] };
      assert.deepEqual(values, [userId, characterId, messageId]);
      assert.ok(sql.includes('m.conversation_id=v.id'));
      assert.ok(sql.includes("m.role='assistant' and m.visible_at<=statement_timestamp()"));
      if (sql.includes('update chat_conversations')) {
        assert.ok(sql.includes('(v.read_through_at,v.read_through_id)<(m.visible_at,m.id)'));
        updates++;
        return { rows: [] };
      }
      assert.ok(sql.includes("jsonb_build_object('at',v.read_through_at,'id',v.read_through_id)"));
      return { rows: owned ? [{ unread_count: 2, read_through:readThrough }] : [] };
    },
    // 已读更新在账号事务内执行，模拟未推进游标时的数据库返回。
    async connect() {
      return {
        query: (sql: string, values: unknown[] = []) => {
          if (['begin','commit','rollback'].includes(sql) || sql.includes('pg_advisory_xact_lock')) return { rows: [] };
          return pool.query(sql,values);
        },
        // 结束已读事务替身。
        release() {},
      };
    },
  } as unknown as pg.Pool;
  const app = buildApp({ pool, webOrigin: 'http://localhost:3002', check: async () => ({ postgres: true, redis: true }),
    clientJwtKey:testClientJwtKey,clientAuthRateLimit: async () => true, clientChatQueueUrl: 'redis://127.0.0.1:1' });
  try {
    const url = `/api/v1/chat/${characterId}/read`;
    const payload = { messageId };
    assert.equal((await app.inject({ method: 'POST', url, payload })).statusCode, 401);
    const headers = { cookie: 'aip_client_session=' + 'a'.repeat(64) };
    assert.equal((await app.inject({ method: 'POST', url, headers, payload })).statusCode, 404);
    owned = true;
    const repeated = await app.inject({ method: 'POST', url, headers, payload });
    assert.equal(repeated.statusCode, 200);
    assert.deepEqual(repeated.json().data,{unreadCount:2,readThrough});
    assert.equal(updates, 2);
  } finally { await app.close(); }
});
