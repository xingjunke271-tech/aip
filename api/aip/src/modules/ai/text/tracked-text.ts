import type pg from 'pg';
import { generateRoutedText, type Attempt, type RoutedResult } from './ai-service.js';
import { OpenAIError, type OpenAITextInput } from '../providers/openai.js';

type InternalTextTask = {
  id: string;
  kind: 'chat-opening' | 'chat-summary';
  deadline: Date;
};

/** 记录已由业务领取的文本调用，复用模型路由及后台任务诊断。 */
export async function runTrackedText<T>(pool: pg.Pool, task: InternalTextTask, input: OpenAITextInput,
  signal: AbortSignal, validate: (text: string) => T) {
  await pool.query(`
    insert into ai_tasks(id,kind,status,input,started_at,deadline_at,queue_scope,wake_pending)
    values($1,$2,'running',$3,clock_timestamp(),$4,'chat',false)
  `, [task.id,task.kind,JSON.stringify(input),task.deadline]);
  let result: RoutedResult | undefined;
  try {
    result = await generateRoutedText(pool,input,signal,undefined,undefined,undefined,async model => {
      const changed = await pool.query(`
        update ai_tasks set result=jsonb_build_object('model',$2::text)
        where id=$1 and status='running' and deadline_at>clock_timestamp()
      `, [task.id,model]);
      if (changed.rowCount !== 1) throw new OpenAIError('AI_TASK_TIMEOUT',504,'AI 任务已超过执行时限');
    });
    signal.throwIfAborted();
    const text = validate(result.text);
    const changed = await pool.query(`
      update ai_tasks set status='completed',result=$2,finished_at=clock_timestamp()
      where id=$1 and status='running' and deadline_at>clock_timestamp()
    `, [task.id,JSON.stringify(result)]);
    if (changed.rowCount !== 1) throw new OpenAIError('AI_TASK_TIMEOUT',504,'AI 任务已超过执行时限');
    return text;
  } catch (error) {
    const timedOut = signal.aborted && signal.reason instanceof DOMException && signal.reason.name === 'TimeoutError';
    const failure = timedOut ? new OpenAIError('AI_TASK_TIMEOUT',504,'AI 任务已超过执行时限')
      : error instanceof OpenAIError ? error
      : signal.aborted ? new OpenAIError('AI_CANCELLED',499,'AI 请求已停止')
      : new OpenAIError('AI_TASK_FAILED',502,'AI 任务执行失败');
    const attempts = error instanceof OpenAIError ? (error as OpenAIError & { attempts?: Attempt[] }).attempts ?? [] : [];
    await pool.query(`
      update ai_tasks set status='failed',error_code=$2,error_message=$3,
        result=coalesce(result,'{}'::jsonb) || $4::jsonb,finished_at=clock_timestamp()
      where id=$1 and status='running'
    `, [task.id,failure.code,failure.message,JSON.stringify(result ?? {attempts})]);
    throw failure;
  }
}
