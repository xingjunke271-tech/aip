// 检查后台会话提示标记，不读取或保存真正的认证票据。
export function hasAdminTicket() {
  return document.cookie.split(';').some((item) => item.trim() === 'aip_admin_ticket=1');
}

// 清理已过期的会话提示，真正会话仍由服务端管理。
export function clearAdminTicket() {
  document.cookie = `aip_admin_ticket=; Path=/; Max-Age=0; SameSite=Strict${location.protocol === 'https:' ? '; Secure' : ''}`;
}
