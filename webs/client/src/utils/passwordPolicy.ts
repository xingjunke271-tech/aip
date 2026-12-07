// 检查客户端新密码的长度，以及是否同时包含字母和数字。
export function isValidClientPassword(password: string): boolean {
  return password.length >= 8 && password.length <= 128
    && /[A-Za-z]/.test(password) && /[0-9]/.test(password);
}
