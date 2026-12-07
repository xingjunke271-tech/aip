import type {FastifyInstance} from 'fastify';
import type pg from 'pg';
import {z} from 'zod';
import {adminActor,AdminOperationError,runAdminOperation} from '../administration/admin-operation.js';
import { readMembershipTerms, readTrialEnd } from '../commerce/commerce-account.js';
import { readClientBalances } from '../chat/assets/chat-assets.js';
const idSchema=z.object({id:z.uuid()}).strict();
const userColumns=`u.id,u.email,coalesce(p.nickname,'') as nickname,coalesce(p.signature,'') as signature,p.avatar_path as "avatarPath",p.gender,coalesce(pref.language,'zh-CN') as language,pref.timezone,u.status,coalesce(u.ban_reason,'') as "banReason",coalesce(u.version,1) as version,u.email_verified_at as "emailVerifiedAt",u.last_login_at as "lastLoginAt",u.created_at as "createdAt",u.updated_at as "updatedAt"`;
const userFrom='from users u left join user_profiles p on p.user_id=u.id left join user_preferences pref on pref.user_id=u.id';
// 注册客户端用户查询与资料管理，按权限返回充值所需的余额。
export function registerUserManagement(app:FastifyInstance,pool:pg.Pool){
  app.get('/users',{config:{permission:'user.read'}},async(request,reply)=>{
    const parsed=z.object({keyword:z.string().trim().max(100).default(''),status:z.enum(['','active','banned']).default(''),page:z.coerce.number().int().min(1).max(100000).default(1),pageSize:z.coerce.number().int().min(1).max(100).default(20)}).strict().safeParse(request.query);
    if(!parsed.success)return reply.code(400).send({error:{message:'用户查询参数无效'}});const {keyword,status,page,pageSize}=parsed.data;
    const where="where ($1='' or strpos(lower(coalesce(p.nickname,'')||' '||coalesce(u.email,'')||' '||u.id::text),lower($1))>0) and ($2='' or u.status=$2)";
    const [rows,count]=await Promise.all([pool.query('select '+userColumns+' '+userFrom+' '+where+' order by u.created_at desc,u.id desc limit $3 offset $4',[keyword,status,pageSize,(page-1)*pageSize]),pool.query('select count(*)::int as total '+userFrom+' '+where,[keyword,status])]);return {data:rows.rows,pagination:{page,pageSize,total:count.rows[0].total}};
  });
  app.get('/users/:id',{config:{permission:'user.read'}},async(request,reply)=>{
    const parsed=idSchema.safeParse(request.params);
    if(!parsed.success)return reply.code(400).send({error:{message:'用户标识无效'}});
    const {id}=parsed.data;
    const {rows}=await pool.query('select '+userColumns+' '+userFrom+' where u.id=$1',[id]);
    if(rows.length!==1)return reply.code(404).send({error:{message:'用户不存在'}});
    const showBalance=adminActor(request).permissions.includes('commerce.grant');
    const [terms,trialEndsAt,balance]=await Promise.all([readMembershipTerms(pool,id),readTrialEnd(pool,id),showBalance?readClientBalances(pool,id):null]);
    const membership=terms.find(term=>new Date(term.startAt).getTime()<=Date.now())??null;
    return {data:{...rows[0],membership,upcomingMembership:terms.filter(term=>term!==membership),trialEndsAt:membership?null:trialEndsAt,
      ...(balance?{starBalance:balance.stars}:{})}};
  });
  app.post('/users/:id/profile',{bodyLimit:4096,config:{permission:'user.write'}},async(request,reply)=>{
    const params=idSchema.safeParse(request.params);const parsed=z.object({version:z.number().int().min(1),nickname:z.string().trim().min(1).max(60),signature:z.string().trim().max(200)}).strict().safeParse(request.body);if(!params.success||!parsed.success)return reply.code(400).send({error:{message:'昵称、签名或版本无效'}});
    const id=params.data.id;const {version,nickname,signature}=parsed.data;
    await runAdminOperation(pool,adminActor(request),{lock:'user:'+id,permission:'user.write',action:'user.profile.update',target:id},async client=>{
      const row=(await client.query('select id,version from users where id=$1',[id])).rows;if(row.length!==1)throw new AdminOperationError(404,'用户不存在');if((row[0].version??1)!==version)throw new AdminOperationError(409,'用户资料已变更，请关闭详情并刷新后重试');
      const profiles=(await client.query('select user_id from user_profiles where user_id=$1',[id])).rows;if(profiles.length>1)throw new AdminOperationError(409,'用户资料异常，请联系管理员');
      if(profiles.length)await client.query('update user_profiles set nickname=$1,signature=$2,updated_at=now() where user_id=$3',[nickname,signature,id]);else await client.query('insert into user_profiles (user_id,nickname,signature) values ($1,$2,$3)',[id,nickname,signature]);
      const updated=await client.query('update users set version=coalesce(version,1)+1,updated_at=now() where id=$1 and coalesce(version,1)=$2 returning id',[id,version]);if(updated.rows.length!==1)throw new AdminOperationError(409,'用户资料已变更，请重试');
    });return {data:{id}};
  });
  app.post('/users/:id/status',{bodyLimit:4096,config:{permission:'user.write'}},async(request,reply)=>{
    const params=idSchema.safeParse(request.params);const parsed=z.object({version:z.number().int().min(1),status:z.enum(['active','banned']),reason:z.string().trim().max(500).default('')}).strict().refine(value=>value.status!=='banned'||!!value.reason).safeParse(request.body);if(!params.success||!parsed.success)return reply.code(400).send({error:{message:'请选择有效状态，封禁时须填写原因'}});
    const id=params.data.id;const {version,status,reason}=parsed.data;
    await runAdminOperation(pool,adminActor(request),{lock:'user:'+id,permission:'user.write',action:status==='banned'?'user.ban':'user.unban',target:id,security:true},async client=>{
      const rows=(await client.query('update users set status=$1,ban_reason=$2,version=coalesce(version,1)+1,updated_at=now() where id=$3 and coalesce(version,1)=$4 returning id',[status,status==='banned'?reason:'',id,version])).rows;if(rows.length!==1)throw new AdminOperationError(409,'用户已变更或不存在，请刷新后重试');
      if(status==='banned')await client.query('update user_sessions set revoked_at=now() where user_id=$1 and revoked_at is null',[id]);
    });return {data:{id}};
  });
}
