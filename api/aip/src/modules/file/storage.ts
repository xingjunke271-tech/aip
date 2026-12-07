import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import OSS from 'ali-oss';
import { z } from 'zod';

export interface ObjectStorage {
  provider: 'local' | 'oss' | 'r2';
  location: string;
  /** 保存经过校验的文件内容。 */
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  /** 删除指定对象，用于失败补偿。 */
  remove(key: string): Promise<void>;
  /** 读取本地内容或取得 CDN 地址。 */
  read(key: string): Promise<{ body?: Buffer; url?: string }>;
  /** 直接读取私有对象的内容，不经公共资源域名。 */
  readPrivate?(key: string): Promise<Buffer>;
}

// 将服务端生成的对象键转换成根目录内路径，拒绝穿越路径。
export function resolveObjectPath(root: string, key: string) {
  if (!/^[a-zA-Z0-9/_-]+\.[a-z0-9]+$/.test(key) || key.includes('..')) throw new Error('Invalid storage key');
  const base = resolve(root);
  const path = resolve(base, key);
  if (!path.startsWith(base + sep)) throw new Error('Invalid storage path');
  return path;
}

// 创建开发环境本地存储，目录不作为静态站点公开。
export function createLocalStorage(root: string): ObjectStorage {
  return {
    provider: 'local', location: resolve(root),
    // 原子创建文件，随机键冲突时拒绝覆盖。
    async put(key, body) { const path = resolveObjectPath(root, key); await mkdir(dirname(path), { recursive: true }); await writeFile(path, body, { flag: 'wx' }); },
    // 删除本地文件，缺失视为已删除。
    async remove(key) { await unlink(resolveObjectPath(root, key)).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') throw error; }); },
    // 读取经过路径限制的本地文件。
    async read(key) { return { body: await readFile(resolveObjectPath(root, key)) }; },
  };
}

const cloudSchema = z.object({ endpoint: z.url().refine((value) => value.startsWith('https://')), region: z.string().min(1), bucket: z.string().min(1), accessKeyId: z.string().min(1), secretAccessKey: z.string().min(1) });

// 读取公开资源域名，云存储必须配置 HTTPS CDN，本地默认同源。
export function readResourceDomain(env: NodeJS.ProcessEnv = process.env): string {
  const domain = (env.RESOURCE_DOMAIN ?? '').trim();
  if (!domain) {
    if (env.STORAGE_PROVIDER === 'oss' || env.STORAGE_PROVIDER === 'r2' || env.OSS_BUCKET || env.R2_BUCKET) throw new Error('Cloud storage requires RESOURCE_DOMAIN');
    return '';
  }
  const url = new URL(domain);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('RESOURCE_DOMAIN must be an HTTPS CDN origin');
  return url.origin;
}

// 返回供前端拼接的资源路径，本地文件仍经鉴权读取。
export function fileResourcePath(file: { id: string; provider: string; object_key: string }, localPath = `/api/admin/v1/files/${file.id}/content`) {
  return file.provider === 'local' ? localPath : `/${file.object_key}`;
}

/** 根据已识别的媒体类型生成通用素材对象键。 */
export function materialObjectKey(mime: string, id: string, extension: string) {
  const type=mime.split('/',1)[0];
  if(type==='image')return `materials/images/${id}.${extension}`;
  if(type==='audio'||type==='video')return `materials/${type}/${id}.${extension}`;
  throw new Error('Unsupported material type');
}

// 从服务端配置创建本地、OSS 和 R2 适配器，保留旧文件的提供方路由。
export function createStorageRegistry(env: NodeJS.ProcessEnv = process.env) {
  const resourceDomain = readResourceDomain(env);
  const active = z.enum(['local', 'oss', 'r2']).parse(env.STORAGE_PROVIDER ?? (env.NODE_ENV === 'production' ? undefined : 'local'));
  if (env.NODE_ENV === 'production' && active === 'local') throw new Error('Production storage must use oss or r2');
  const adapters = new Map<string, ObjectStorage>();
  if (env.NODE_ENV !== 'production') adapters.set('local', createLocalStorage(env.STORAGE_LOCAL_ROOT ?? './var/uploads'));
  if (env.R2_BUCKET || active === 'r2') {
    const config = cloudSchema.parse({ endpoint: env.R2_ENDPOINT, region: 'auto', bucket: env.R2_BUCKET, accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY });
    const client = new S3Client({ ...config, credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey }, requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED', maxAttempts: 2 });
    adapters.set('r2', {
      provider: 'r2', location: `${config.endpoint}/${config.bucket}`,
      // 上传私有 R2 对象。
      async put(key, body, contentType) { await client.send(new PutObjectCommand({ Bucket: config.bucket, Key: key, Body: body, ContentType: contentType }), { abortSignal: AbortSignal.timeout(30000) }); },
      // 删除 R2 对象。
      async remove(key) { await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }), { abortSignal: AbortSignal.timeout(15000) }); },
      // 云端读取统一走配置的 CDN。
      async read(key) { return { url: `${resourceDomain}/${key}` }; },
      // 读取 R2 私有对象内容。
      async readPrivate(key) {
        const result=await client.send(new GetObjectCommand({Bucket:config.bucket,Key:key}),{abortSignal:AbortSignal.timeout(15000)});
        if (!result.Body) throw new Error('Private object missing');
        return Buffer.from(await result.Body.transformToByteArray());
      },
    });
  }
  if (env.OSS_BUCKET || active === 'oss') {
    const config = cloudSchema.parse({ endpoint: env.OSS_ENDPOINT, region: env.OSS_REGION, bucket: env.OSS_BUCKET, accessKeyId: env.OSS_ACCESS_KEY_ID, secretAccessKey: env.OSS_ACCESS_KEY_SECRET });
    const client = new OSS({ region: config.region, endpoint: config.endpoint, bucket: config.bucket, accessKeyId: config.accessKeyId, accessKeySecret: config.secretAccessKey, secure: true, authorizationV4: true, timeout: 30000 });
    adapters.set('oss', {
      provider: 'oss', location: `${config.endpoint}/${config.bucket}`,
      // 上传私有 OSS 对象，桶权限由部署配置保证。
      async put(key, body, contentType) { await client.put(key, body, { mime: contentType }); },
      // 删除 OSS 对象。
      async remove(key) { await client.delete(key); },
      // 云端读取统一走配置的 CDN。
      async read(key) { return { url: `${resourceDomain}/${key}` }; },
      // 读取 OSS 私有对象内容。
      async readPrivate(key) {
        const {content}=await client.get(key);
        if (!Buffer.isBuffer(content)) throw new Error('Private object missing');
        return content;
      },
    });
  }
  const selected = adapters.get(active);
  if (!selected) throw new Error('Storage provider unavailable');
  return { active: selected, adapters };
}
