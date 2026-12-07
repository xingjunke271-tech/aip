import { reactive } from "vue";
import { isValidClientPassword } from '@client/utils/passwordPolicy';

export const auth = reactive({
  signedIn: sessionStorage.getItem("aip-preview-signed-out") !== "1",
});
let registeredAccount: { email: string; password: string } | null = null;

// 校验原型账号并进入登录状态，不调用真实认证服务。
export function loginPreview(email: string, password: string): boolean {
  const normalized = email.trim().toLowerCase();
  const valid =
    (normalized === "demo@aip.test" && password === "aip123456!") ||
    (registeredAccount?.email === normalized &&
      registeredAccount.password === password);
  if (!valid) return false;
  auth.signedIn = true;
  sessionStorage.removeItem("aip-preview-signed-out");
  return true;
}

// 保存本次页面会话的注册凭证并登录，密码不写入浏览器存储。
export function registerPreview(email: string, password: string) {
  if (!isValidClientPassword(password)) throw new Error('密码至少 8 位，须包含字母和数字');
  registeredAccount = { email: email.trim().toLowerCase(), password };
  auth.signedIn = true;
  sessionStorage.removeItem("aip-preview-signed-out");
}

// 退出原型会话，刷新后仍保持退出状态。
export function logoutPreview() {
  auth.signedIn = false;
  sessionStorage.setItem("aip-preview-signed-out", "1");
}
