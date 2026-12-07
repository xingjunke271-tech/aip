import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type pg from 'pg';
import { loadAIEnvironment } from '../providers/openai-config.js';
import { OpenAIError } from '../providers/openai.js';
import type { TextProvider } from '../providers/text-providers.js';
type CredentialProvider = TextProvider | 'frwi';

// 读取独立于数据库的加密主密钥，配置异常时拒绝保存或解密。
function encryptionKey() {
  loadAIEnvironment();
  const value = process.env.AI_SECRETS_KEY ?? '';
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length !== 32 || bytes.toString('base64') !== value) throw new OpenAIError('AI_SECRETS_NOT_CONFIGURED', 503, '尚未配置服务端密钥加密主密钥');
  return bytes;
}

// 使用独立随机 IV 加密供应商密钥，不存储可逆的明文或裸编码。
export function encryptAIKey(value: string, context='openai') {
  const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(`aip:ai-connection:${context}:v1`));
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), encrypted.toString('base64')].join('.');
}

// 解密受保护的供应商密钥，失败时只返回脱敏错误。
export function decryptAIKey(value: string, context='openai') {
  const key = encryptionKey();
  try {
    const [version, iv, tag, encrypted, extra] = value.split('.');
    if (version !== 'v1' || !iv || !tag || !encrypted || extra) throw new Error('invalid');
    const cipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv,'base64'));
    cipher.setAAD(Buffer.from(`aip:ai-connection:${context}:v1`)); cipher.setAuthTag(Buffer.from(tag,'base64'));
    return Buffer.concat([cipher.update(Buffer.from(encrypted,'base64')), cipher.final()]).toString('utf8');
  } catch { throw new OpenAIError('AI_SECRET_UNAVAILABLE', 503, '模型密钥无法解密，请检查加密主密钥配置'); }
}

// 按供应商和模型通道读取密钥，不从环境或其他供应商的通道回退。
export async function readAIKey(pool: pg.Pool, modelId:string, provider:CredentialProvider='openai') {
  const rows = (await pool.query('select encrypted_key,encryption_context from ai_connections where id=$1',[`${provider}:${modelId}`])).rows;
  if (rows.length > 1) throw new OpenAIError('AI_CONFIG_INVALID', 503, '模型连接配置异常');
  if(!rows[0])throw new OpenAIError('AI_NOT_CONFIGURED',503,'当前模型尚未配置 Key');
  return decryptAIKey(rows[0].encrypted_key,rows[0].encryption_context??'openai');
}

// 返回密钥掩码及版本，不向客户端回传原文或密文。
export async function aiConnectionStatus(pool: pg.Pool | pg.PoolClient, modelId:string, provider:CredentialProvider='openai') {
  const rows = (await pool.query('select key_hint,version from ai_connections where id=$1',[`${provider}:${modelId}`])).rows;
  return { configured: rows.length === 1, keyHint: rows[0] ? `••••${rows[0].key_hint}` : '', credentialVersion: rows[0]?.version ?? 0 };
}

// 在已持有模型配置锁的事务内写入独立密钥，校验版本且审计不含明文。
export async function writeAIKey(db:pg.PoolClient,actor:string|null,value:string,version:number,modelId:string, provider:CredentialProvider='openai'){
  const connectionId=`${provider}:${modelId}`;
  const encrypted=encryptAIKey(value,connectionId);
  await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))',[`ai-key:${connectionId}`]);
  const rows=(await db.query('select version from ai_connections where id=$1',[connectionId])).rows;
  if(rows.length>1||(rows[0]?.version??0)!==version)throw new OpenAIError('AI_VERSION_CONFLICT',409,'当前模型 Key 已被更新，请刷新后重试');
  if(rows.length)await db.query("update ai_connections set encrypted_key=$1,key_hint=$2,version=$3,updated_at=now(),updated_by=$4,encryption_context=$6,balance_result=null,balance_next_refresh_at=now()+interval '4 hours',balance_lease_token=null,balance_lease_until=null where id=$5",[encrypted,value.slice(-4),version+1,actor,connectionId,connectionId]);
  else await db.query('insert into ai_connections (id,encrypted_key,key_hint,version,updated_by,encryption_context) values ($5,$1,$2,$3,$4,$5)',[encrypted,value.slice(-4),1,actor,connectionId]);
  await db.query('insert into admin_audit_logs (admin_user_id,action,target_id) values ($1,$2,$3)',[actor,'ai.connection.key.update',connectionId]);
}
