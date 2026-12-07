import type {FastifyRequest} from 'fastify';
import type pg from 'pg';
export type AdminActor={id:string;superAdmin:boolean;permissions:string[]};
export class AdminOperationError extends Error{
  // 创建可安全返回后台的业务错误。
  constructor(public statusCode:number,message:string){super(message);}
}
// 读取入口已经完成鉴权的后台操作上下文。
export function adminActor(request:FastifyRequest):AdminActor{return (request as FastifyRequest&{admin:AdminActor}).admin;}
// 在稳定业务锁内执行变更和审计，安全操作额外验证执行时权限。
export async function runAdminOperation<T>(pool:pg.Pool,actor:AdminActor,options:{lock:string;permission:string;action:string;target:string|((result:T)=>string|null);security?:boolean},operation:(client:pg.PoolClient)=>Promise<T>):Promise<T>{
  const client=await pool.connect();try{await client.query('begin');
    if(options.security){await client.query("select pg_advisory_xact_lock(hashtextextended('admin-security',0))");const accounts=(await client.query("select role_ids from admin_users where id=$1 and status='active'",[actor.id])).rows;if(accounts.length!==1)throw new AdminOperationError(401,'登录已失效');const roles=(await client.query('select code,permissions from admin_roles where id=any($1::uuid[])',[accounts[0].role_ids??[]])).rows;if(!roles.some(role=>role.code==='super_admin'||role.permissions?.includes(options.permission)))throw new AdminOperationError(403,'操作权限已变更，请刷新后重试');}
    await client.query('select pg_advisory_xact_lock(hashtextextended($1,0))',[options.lock]);
    const result=await operation(client);
    const target=typeof options.target==='function'?options.target(result):options.target;
    if(target!==null)await client.query('insert into admin_audit_logs (admin_user_id,action,target_id) values ($1,$2,$3)',[actor.id,options.action,target]);
    await client.query('commit');return result;
  }catch(error){await client.query('rollback');throw error;}finally{client.release();}
}
