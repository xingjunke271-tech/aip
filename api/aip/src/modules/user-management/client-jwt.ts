import { SignJWT, jwtVerify } from 'jose';
import { z } from 'zod';

export const clientTokenLifetime = 86_400;
const algorithm = 'HS256';
const issuer = 'aip';
const audience = 'aip-client';
const tokenType = 'aip-client-session+jwt';
const sessionClaims = z.object({ sub: z.uuid(), jti: z.uuid() });

/** 读取所有 API 副本共用的 32 字节客户端 JWT 密钥。 */
export function readClientJwtKey(value: string | undefined) {
  if (!value || !/^[A-Za-z0-9_-]{43}$/.test(value)) {
    throw new Error('CLIENT_JWT_SECRET 必须配置为 32 字节随机值的 Base64URL 编码');
  }
  const key = Buffer.from(value,'base64url');
  if (key.length !== 32 || key.toString('base64url') !== value) {
    throw new Error('CLIENT_JWT_SECRET 的 Base64URL 编码无效');
  }
  return key;
}

/** 签发绑定账号、会话编号及到期时间的客户端 JWT。 */
export function signClientJwt(key: Uint8Array, userId: string, sessionId: string, issuedAt: number) {
  return new SignJWT().setProtectedHeader({ alg:algorithm, typ:tokenType })
    .setIssuer(issuer).setAudience(audience).setSubject(userId).setJti(sessionId)
    .setIssuedAt(issuedAt).setExpirationTime(issuedAt+clientTokenLifetime).sign(key);
}

/** 校验签名、用途、时效和账号会话标识，返回可信声明。 */
export async function verifyClientJwt(key: Uint8Array, token: string) {
  try {
    const { payload } = await jwtVerify(token,key,{
      algorithms:[algorithm],issuer,audience,typ:tokenType,maxTokenAge:clientTokenLifetime,
      requiredClaims:['sub','jti','iat','exp'],
    });
    const claims = sessionClaims.safeParse(payload);
    return claims.success ? claims.data : null;
  } catch { return null; }
}

declare module 'fastify' {
  interface FastifyInstance { clientJwtKey: Uint8Array }
}
