import type pg from 'pg';
import type { ClientFeedbackMessage, ClientFeedbackUpdate } from '@aip/contracts';

export const CLIENT_FEEDBACK_CHANNEL='aip:client:feedback-reply';
export type NotifyClientFeedback=(userId:string,feedbackId:string,replyId?:string)=>void;

// 按账号读取反馈状态及可选的公开回复，内部备注不进入通知。
export async function readFeedbackNotification(pool:pg.Pool,userId:string,feedbackId:string,replyId?:string):Promise<ClientFeedbackUpdate|undefined> {
  const {rows:[row]}=await pool.query<Pick<ClientFeedbackUpdate,'status'|'updatedAt'> & {message:ClientFeedbackMessage|null}>(`
    select f.status,f.updated_at as "updatedAt",
      case when e.id is not null then
        jsonb_build_object('id',e.id,'kind',e.kind,'content',e.content,'createdAt',e.created_at)
      end as message
    from feedback f left join feedback_entries e on e.feedback_id=f.id and e.id=$3::uuid and e.kind='reply'
    where f.user_id=$1 and f.id=$2 and ($3::uuid is null or e.id is not null)
  `,[userId,feedbackId,replyId??null]);
  if (!row) return;
  const {message,...state}=row;
  return message ? {type:'feedback-reply',feedbackId,...state,message} : {type:'feedback-status',feedbackId,...state};
}
