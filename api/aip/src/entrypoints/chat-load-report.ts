import { createInterface } from 'node:readline';
import pg from 'pg';

// 从多个 API 和 Worker 的日志中只提取耗时数字，报告不输出消息或账号信息。
const through=new Date();
const minutes=10;
const from=new Date(through.getTime()-minutes*60000);
const sendTimes:number[]=[];
const replyTimes:number[]=[];
let accepted=0;
let committed=0;
for await (const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
  if (!line.includes('"chat_send_finished"') && !line.includes('"chat_reply_committed"') && !line.includes('"chat_message_accepted"')) continue;
  let entry;
  try {entry=JSON.parse(line);} catch {continue;}
  const at=entry.time??Date.parse(entry.committedAt);
  if(!Number.isFinite(at)||at<from.getTime()||at>through.getTime())continue;
  if(entry.event==='chat_message_accepted') accepted++;
  if(entry.event==='chat_send_finished' && entry.status===202 && Number.isFinite(entry.elapsedMs))sendTimes.push(entry.elapsedMs);
  if(entry.event==='chat_reply_committed'){
    committed++;
    const elapsed=at-Date.parse(entry.receivedAt);
    if(Number.isFinite(elapsed)&&elapsed>=0)replyTimes.push(elapsed);
  }
}

function p95(values:number[]) {
  values.sort((a,b)=>a-b);
  return values[Math.ceil(values.length*0.95)-1]??null;
}

const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1,statement_timeout:10000});
try {
  const {rows:[stats]}=await pool.query(`
    select
      (select count(*)::int from chat_reply_rounds where created_at between $1 and $2) as entered,
      (select round((percentile_cont(0.95) within group (order by extract(epoch from started_at-created_at)*1000))::numeric)::int
        from ai_tasks where kind='client-chat' and started_at between $1 and $2) as queue_ms,
      (select round(extract(epoch from statement_timestamp()-min(m.visible_at)))::int
        from chat_messages m left join chat_reply_rounds r on r.id=m.reply_round_id
        where m.role='user' and m.part=0 and m.reply_language is not null and m.type is distinct from 'photo-action'
          and r.first_visible_at is null and not exists (select 1 from chat_messages a where a.conversation_id=m.conversation_id
            and a.role='assistant' and (a.task_id=m.task_id or a.reply_round_id=m.reply_round_id))) as oldest_seconds
  `,[from,through]);
  console.log(JSON.stringify({from:from.toISOString(),through:through.toISOString(),acceptedMessages:accepted,
    sendSamples:sendTimes.length,sendP95Ms:p95(sendTimes),enteredRoundsPerMinute:stats.entered/minutes,
    queueP95Ms:stats.queue_ms,committedRounds:committed,committedRoundsPerMinute:committed/minutes,
    replySamples:replyTimes.length,firstInputToCommitP95Ms:p95(replyTimes),oldestUnansweredSeconds:stats.oldest_seconds},null,2));
} finally {await pool.end();}
