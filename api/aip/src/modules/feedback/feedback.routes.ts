import {randomUUID} from 'node:crypto';
import type {FastifyInstance} from 'fastify';
import type pg from 'pg';
import type { AdminFeedbackHandleResult } from '@aip/contracts';
import {z} from 'zod';
import {adminActor,AdminOperationError,runAdminOperation} from '../administration/admin-operation.js';
import {listFeedbackAttachments,sendFeedbackAttachment} from './feedback-attachments.js';
import type { NotifyClientFeedback } from './feedback-notifications.js';
const idSchema=z.object({id:z.uuid().toLowerCase()}).strict();
const statusSchema=z.enum(['pending','processing','resolved','closed']);
const from='from feedback f left join users u on u.id=f.user_id left join user_profiles p on p.user_id=u.id left join admin_users a on a.id=f.handler_admin_id';
const columns=`f.id,f.user_id as "userId",p.nickname,u.email,f.title,f.category,f.status,coalesce(f.version,1) as version,a.display_name as "handlerName",f.created_at as "createdAt",f.updated_at as "updatedAt",f.closed_at as "closedAt"`;
// 注册反馈查询和处理接口，只读取反馈内容，不开放用户聊天正文。
export function registerFeedbackRoutes(app:FastifyInstance,pool:pg.Pool,notify?:NotifyClientFeedback){
  app.get('/feedback',{config:{permission:'feedback.read'}},async(request,reply)=>{
    const parsed=z.object({keyword:z.string().trim().max(100).default(''),status:z.union([z.literal(''),statusSchema]).default(''),category:z.enum(['','bug','account','billing','suggestion','other']).default(''),page:z.coerce.number().int().min(1).max(100000).default(1),pageSize:z.coerce.number().int().min(1).max(100).default(20)}).strict().safeParse(request.query);if(!parsed.success)return reply.code(400).send({error:{message:'反馈查询参数无效'}});
    const {keyword,status,category,page,pageSize}=parsed.data;const values=[keyword,status,category];const where="where ($1='' or strpos(lower(coalesce(f.title,'')||' '||coalesce(p.nickname,'')||' '||coalesce(u.email,'')||' '||f.id::text),lower($1))>0) and ($2='' or f.status=$2) and ($3='' or f.category=$3)";
    const [rows,count,summary]=await Promise.all([pool.query('select '+columns+' '+from+' '+where+' order by f.created_at desc,f.id desc limit $4 offset $5',[...values,pageSize,(page-1)*pageSize]),pool.query('select count(*)::int as total '+from+' '+where,values),pool.query('select status,count(*)::int as count from feedback group by status')]);return {data:rows.rows,pagination:{page,pageSize,total:count.rows[0].total},summary:Object.fromEntries(summary.rows.map(row=>[row.status,row.count]))};
  });
  app.get('/feedback/:id',{config:{permission:'feedback.read'}},async(request,reply)=>{
    const parsed=idSchema.safeParse(request.params);if(!parsed.success)return reply.code(400).send({error:{message:'反馈标识无效'}});
    const id=parsed.data.id;
    const {rows}=await pool.query('select '+columns+',f.content,f.contact,f.diagnostics,host(f.submitted_ip) as "submittedIp" '+from+' where f.id=$1',[id]);
    if(rows.length!==1)return reply.code(404).send({error:{message:'反馈不存在'}});
    const [entries,attachments]=await Promise.all([
      pool.query(`select e.id,e.kind,e.content,e.status,a.display_name as "adminName",e.created_at as "createdAt" from feedback_entries e left join admin_users a on a.id=e.admin_user_id where e.feedback_id=$1 order by e.created_at desc,e.id desc limit 100`,[id]),
      listFeedbackAttachments(pool,id),
    ]);
    return reply.header('Cache-Control','no-store').send({data:{...rows[0],attachments,entries:entries.rows.reverse()}});
  });
  app.get('/feedback/:id/attachments/:attachmentId',{config:{permission:'feedback.read'}},async(request,reply)=>
    sendFeedbackAttachment(pool,reply,request.params));
  app.post('/feedback/:id/handle',{bodyLimit:32768,config:{permission:'feedback.write'}},async(request,reply)=>{
    const params=idSchema.safeParse(request.params);const parsed=z.object({version:z.number().int().min(1),status:statusSchema,reply:z.string().trim().max(4000).default(''),note:z.string().trim().max(2000).default('')}).strict().safeParse(request.body);if(!params.success||!parsed.success)return reply.code(400).send({error:{message:'处理状态、回复或备注无效'}});
    const id=params.data.id;const actor=adminActor(request);const {version,status,reply:content,note}=parsed.data;
    const replyId=content?randomUUID():undefined;
    const result=await runAdminOperation(pool,actor,{lock:'feedback:'+id,permission:'feedback.write',action:'feedback.handle',target:id},async client=>{
      const rows=(await client.query('select status,version,user_id from feedback where id=$1',[id])).rows;if(rows.length!==1)throw new AdminOperationError(404,'反馈不存在');const row=rows[0];if((row.version??1)!==version)throw new AdminOperationError(409,'反馈已由其他人员处理，请重新打开详情');
      if(content&&(row.status==='resolved'||row.status==='closed'))throw new AdminOperationError(409,'该反馈已结束，恢复处理后才可回复');
      if(row.status===status&&!content&&!note)throw new AdminOperationError(400,'请修改状态、填写回复或内部备注');
      if(status==='resolved'&&row.status!==status&&!content){const previous=await client.query("select id from feedback_entries where feedback_id=$1 and kind='reply' limit 1",[id]);if(!previous.rows.length)throw new AdminOperationError(400,'标记已解决前请填写处理回复');}
      for(const [kind,text] of [['reply',content],['note',note],...(row.status!==status?[['status','']]:[])]){if(kind!=='status'&&!text)continue;await client.query('insert into feedback_entries (id,feedback_id,admin_user_id,kind,content,status) values ($1,$2,$3,$4,$5,$6)',[kind==='reply'?replyId:randomUUID(),id,actor.id,kind,text,kind==='status'?status:null]);}
      const updated=await client.query<AdminFeedbackHandleResult>(`
        update feedback set status=$1,handler_admin_id=$2,version=coalesce(version,1)+1,updated_at=clock_timestamp(),
          closed_at=case when $1 in ('resolved','closed') then now() else null end
        where id=$3 and coalesce(version,1)=$4
        returning id,status,version,updated_at as "updatedAt",closed_at as "closedAt"
      `,[status,actor.id,id,version]);
      if(updated.rows.length!==1)throw new AdminOperationError(409,'反馈已变更，请重新打开详情');
      return {data:updated.rows[0]!,userId:row.user_id as string|null,statusChanged:row.status!==status};
    });
    if (result.userId && (replyId || result.statusChanged)) notify?.(result.userId,id,replyId);
    return {data:result.data};
  });
}
