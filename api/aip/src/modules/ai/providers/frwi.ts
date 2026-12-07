import { readAIResponse, sanitizeAIResponse } from './ai-response.js';
import { z } from 'zod';
import { OpenAIError } from './openai.js';

export const frwiModels = ['ponyxlv2','titan-text2image','frwi-realistic','qwen-image21-edit','ltx2.3-i2v','voxcpm','qwen3-tts'] as const;
const referenceImage = z.url().max(4096).refine(value => {const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password;}, '参考图片须为可公开读取的 HTTPS URL');
const promptText = z.string().min(1).max(4000).refine(value => !!value.trim());
const imageFields = {id:z.uuid(),priority:z.enum(['normal','high']).default('normal'),modelId:z.string().regex(/^[a-zA-Z0-9_.:-]{1,100}$/).optional(),prompt:promptText,negativePrompt:z.string().max(4000).default(''),width:z.number().int().min(768).max(1536).default(768),height:z.number().int().min(768).max(1536).default(1024)};
const imageTaskSchema = z.discriminatedUnion('kind',[
  z.object({...imageFields,kind:z.literal('image'),expectedModel:z.enum(['ponyxlv2','titan-text2image','frwi-realistic']).optional()}).strict(),
  z.object({...imageFields,kind:z.literal('image-edit'),expectedModel:z.literal('qwen-image21-edit').optional(),imageFileId:z.uuid().optional(),imageUrls:z.tuple([referenceImage]).optional()}).strict(),
]).refine(value=>value.expectedModel===undefined||value.modelId!==undefined).refine(value=>value.kind!=='image-edit'||Number(!!value.imageFileId)+Number(!!value.imageUrls)===1,{message:'图生图须选择一张参考图'}).refine(value=>value.kind!=='image-edit'||value.width%8===0&&value.height%8===0,{message:'图生图宽高须为 8 的倍数'});
const videoTaskSchema = z.object({
  id:z.uuid(),kind:z.literal('video'),priority:z.enum(['normal','high']).default('normal'),
  modelId:z.string().regex(/^[a-zA-Z0-9_.:-]{1,100}$/).optional(),expectedModel:z.literal('ltx2.3-i2v').optional(),
  prompt:promptText,imageFileId:z.uuid().optional(),imageUrls:z.tuple([referenceImage]).optional(),
  width:z.number().int().min(256).max(1920).multipleOf(32).default(768),height:z.number().int().min(256).max(1920).multipleOf(32).default(1024),
  duration:z.number().int().min(1).max(60).default(8),fps:z.number().int().min(16).max(60).default(30),
}).strict().refine(value=>value.expectedModel===undefined||value.modelId!==undefined).refine(value=>Number(!!value.imageFileId)+Number(!!value.imageUrls)===1,{message:'图生视频须选择一张参考图'});
export const speechLanguages=['Chinese','English','Japanese','Korean','German','French','Russian','Portuguese','Spanish','Italian'] as const;
const speechTaskSchema=z.object({
  id:z.uuid(),kind:z.literal('speech'),priority:z.enum(['normal','high']).default('normal'),
  modelId:z.string().regex(/^[a-zA-Z0-9_.:-]{1,100}$/).optional(),expectedModel:z.enum(['voxcpm','qwen3-tts']).optional(),
  prompt:promptText,audioFileId:z.uuid().optional(),
  audioUrl:z.url().max(4096).refine(value=>{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password;},'参考音频须为公开 HTTPS URL').optional(),
  language:z.enum(speechLanguages).default('Chinese'),voiceDescription:z.string().max(1000).default('温柔的语气'),
}).strict().refine(value=>value.expectedModel===undefined||value.modelId!==undefined).refine(value=>Number(!!value.audioFileId)+Number(!!value.audioUrl)===1,{message:'请选择一段参考音频'});
export const mediaTaskSchema=z.union([imageTaskSchema,videoTaskSchema,speechTaskSchema]);
export type MediaTaskInput=z.infer<typeof mediaTaskSchema>;
const receiptSchema = z.object({ task_id: z.string().min(1).max(100), uuid: z.string().min(1).max(100), status: z.preprocess(value => typeof value === 'string' && ['-1','0','1','2'].includes(value) ? Number(value) : value, z.union([z.literal(-1), z.literal(0), z.literal(1), z.literal(2)])) });
const resultSchema = receiptSchema.extend({ width: z.number().int().positive().nullish(), height: z.number().int().positive().nullish(), out_data: z.array(z.url().max(4096)).max(1).nullish() });

// 读取服务端允许的 FRWI 地址，不允许前端指定任意请求目标。
export function frwiEndpoint() {
  const raw = process.env.FRWI_API_BASE_URL?.trim() || 'https://p0-api.inaiai.com';
  let url: URL;
  try { url = new URL(raw); } catch { throw new OpenAIError('AI_CONFIG_INVALID', 503, 'FRWI 接口地址无效'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new OpenAIError('AI_CONFIG_INVALID', 503, 'FRWI 接口地址必须是 HTTPS 域名');
  return url.origin;
}

// 创建表单异步媒体适配器；只提交一次，完成状态通过独立查询确认。
export function createFRWIClient(key: string, endpoint = frwiEndpoint(), transport: typeof fetch = fetch, onResponse?: (body: unknown) => void, onRequest?: (body: unknown) => void) {
  // 调用固定路径并限制响应大小，响应脱敏后交给任务保存，不记录凭据、请求头或响应正文日志。
  async function call(path: string, signal: AbortSignal, body?: URLSearchParams | FormData) {
    onRequest?.(sanitizeAIResponse({method:body?'POST':'GET',path,...(body?{body:Object.fromEntries(body)}:{})},key));
    let response: Response;
    try { response = await transport(`${endpoint}${path}`, { method: body ? 'POST' : 'GET', headers: { apikey: key }, ...(body ? { body } : {}), redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]) }); }
    catch { throw new OpenAIError(signal.aborted ? 'AI_CANCELLED' : body ? 'AI_SUBMISSION_UNCERTAIN' : 'AI_CONNECTION_FAILED', 502, body ? '提交结果未确认，请勿重复生成，可凭任务编号核对' : 'FRWI 任务查询暂不可用'); }
    let raw: unknown;
    try { raw = await readAIResponse(response,262144); } catch { throw new OpenAIError('AI_RESPONSE_INCOMPLETE',502,'FRWI 返回格式无效或过大'); }
    onResponse?.(sanitizeAIResponse(raw,key));
    if (!response.ok) {
      const code = response.status === 401 || response.status === 403 ? 'AI_AUTH_FAILED' : response.status === 402 ? 'AI_QUOTA_EXHAUSTED' : response.status === 429 ? 'AI_RATE_LIMITED' : body ? 'AI_SUBMISSION_UNCERTAIN' : 'AI_UPSTREAM_FAILED';
      throw new OpenAIError(code, 502, code === 'AI_AUTH_FAILED' ? 'FRWI 密钥验证失败' : code === 'AI_QUOTA_EXHAUSTED' ? 'FRWI 余额不足' : code === 'AI_RATE_LIMITED' ? 'FRWI 请求过于频繁' : 'FRWI 请求失败，请核对任务状态');
    }
    return raw;
  }
  return {
    // 提交图片、视频或语音一次，按当前型号转换供应商参数。
    async submit(input: MediaTaskInput, notifyUrl: string | undefined, signal: AbortSignal, model: typeof frwiModels[number] = 'ponyxlv2') {
      const form = input.kind==='video'||input.kind==='speech'?new FormData():new URLSearchParams();
      if(input.kind==='speech'){
        if(!['voxcpm','qwen3-tts'].includes(model)||!input.audioUrl)throw new OpenAIError('AI_REFERENCE_INVALID',400,'请先解析语音合成参考音频及模型');
        const fields={audio_url:input.audioUrl,text:input.prompt,task_id:input.id,bid:input.id,...(model==='voxcpm'?{voice_description:input.voiceDescription,is_encrypt:false}:{language:input.language})};
        // 供应商异步回调按用户要求后续统一接入，本次声音合成仅轮询结果。
        for(const [name,value] of Object.entries(fields))form.set(name,String(value));
        const path=model==='voxcpm'?'/api/public/tts_voice_cloning/voxcpm':'/api/public/tts_voice_cloning/qwen3';
        const value=receiptSchema.safeParse(await call(path,signal,form));
        if(!value.success||value.data.task_id!==input.id)throw new OpenAIError('AI_SUBMISSION_UNCERTAIN',502,'FRWI 任务回执不匹配，请勿重复合成');
        return value.data;
      }
      if(['voxcpm','qwen3-tts'].includes(model))throw new OpenAIError('AI_MODEL_KIND_INVALID',400,'图片和视频任务不能使用语音模型');
      if(input.kind==='video'){
        if(model!=='ltx2.3-i2v'||input.imageUrls?.length!==1)throw new OpenAIError('AI_REFERENCE_INVALID',400,'请先解析图生视频参考图片及模型');
        for(const [name,value] of Object.entries({image_url:input.imageUrls[0],text:input.prompt,width:input.width,height:input.height,duration:input.duration,fps:input.fps,task_id:input.id,bid:input.id,is_encrypt:false,video_format:'video/h264-mp4',...(notifyUrl?{notify_url:notifyUrl}:{})}))form.set(name,String(value));
        const value=receiptSchema.safeParse(await call('/api/public/i2v_short_video/2sampling_ltx2_3',signal,form));
        if(!value.success||value.data.task_id!==input.id)throw new OpenAIError('AI_SUBMISSION_UNCERTAIN',502,'FRWI 任务回执不匹配，请勿重复生成');
        return value.data;
      }
      if(model==='ltx2.3-i2v')throw new OpenAIError('AI_MODEL_KIND_INVALID',400,'图片任务不能使用视频模型');
      const edit=input.kind==='image-edit';
      if(edit&&input.imageUrls?.length!==1)throw new OpenAIError('AI_REFERENCE_INVALID',400,'请先解析图生图参考图片');
      if(edit&&model!=='qwen-image21-edit'||!edit&&model==='qwen-image21-edit')throw new OpenAIError('AI_MODEL_KIND_INVALID',400,'文生图与图生图模型不匹配');
      const promptFields=edit?{positive_prompt:input.prompt,image_urls:JSON.stringify(input.imageUrls)}:model==='frwi-realistic'?{positive_prompt:input.prompt}:{prompt:input.prompt,...(model==='ponyxlv2'?{}:{model})};
      for(const [name,value] of Object.entries({...promptFields,negative_prompt:input.negativePrompt,width:input.width,height:input.height,batch_size:1,task_id:input.id,bid:input.id,is_encrypt:false,...(notifyUrl?{notify_url:notifyUrl}:{})}))form.set(name,String(value));
      const path=edit?'/api/public/qwen_image21_multi_image_edit':model==='frwi-realistic'?'/api/public/ai_chuangzuo_wenshengtu_xieshi_fengge':'/api/public/generate/text2image';
      const value=receiptSchema.safeParse(await call(path,signal,form));
      if (!value.success || value.data.task_id !== input.id) throw new OpenAIError('AI_SUBMISSION_UNCERTAIN', 502, 'FRWI 任务回执不匹配，请勿重复生成');
      return value.data;
    },
    // 用同一接入方 Key 查询业务任务，回调内容不作为完成凭证。
    async query(id: string, uuid: string, signal: AbortSignal) {
      const value = resultSchema.safeParse(await call(`/api/public/task?task_id=${encodeURIComponent(id)}`, signal));
      if (!value.success || value.data.task_id !== id || value.data.uuid !== uuid) throw new OpenAIError('AI_RESPONSE_INCOMPLETE', 502, 'FRWI 任务查询结果不匹配');
      if (value.data.status === 2 && value.data.out_data?.length !== 1) throw new OpenAIError('AI_RESPONSE_INCOMPLETE', 502, 'FRWI 已完成但缺少资源地址，需核对生成返回格式');
      if(value.data.status===2&&value.data.out_data?.some(source=>{const url=new URL(source);return url.protocol!=='https:'||!!url.username||!!url.password;}))throw new OpenAIError('AI_RESOURCE_INVALID',502,'供应商资源地址格式无效');
      return value.data;
    },
  };
}
