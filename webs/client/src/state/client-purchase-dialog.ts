import { shallowRef } from 'vue';
import { clientAccount } from '../api/client-api';
import { showClientAuth } from './client-auth-dialog';

export const clientPurchaseTarget = shallowRef<{ id:string; name:string }>();

/** 在当前页面打开指定角色的购买申请，未登录时先显示登录弹窗。 */
export function showClientPurchase(character:{ id:string; name:string }) {
  if (!clientAccount.value) {
    showClientAuth('login');
    return;
  }
  clientPurchaseTarget.value = { id:character.id,name:character.name };
}
