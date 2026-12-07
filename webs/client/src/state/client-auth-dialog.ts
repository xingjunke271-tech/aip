import { shallowRef } from 'vue';

export const clientAuthDialog = shallowRef<{ mode: 'login' | 'register'; next?: string } | null>(null);

/** 打开客户端认证弹窗，并保留登录后的目标地址。 */
export function showClientAuth(mode: 'login' | 'register', next?: string) {
  clientAuthDialog.value = { mode, next };
}
