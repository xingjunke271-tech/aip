import type { FastifyRequest } from 'fastify';
import { isIP } from 'node:net';

/** 生产会话默认使用安全 Cookie，仅显式指定的同源 HTTP 测试 IP 可例外。 */
export function sessionCookieSecurity(request: FastifyRequest): string {
  if (process.env.NODE_ENV !== 'production') return '';
  const host = request.headers.host;
  if (host && host === process.env.AIP_HTTP_TEST_HOST && request.protocol === 'http'
    && (!request.headers.origin || request.headers.origin === 'http://' + host)) {
    const ip = host.startsWith('[') ? host.slice(1, host.indexOf(']')) : host.split(':')[0];
    if (ip && isIP(ip)) return '';
  }
  return '; Secure';
}
