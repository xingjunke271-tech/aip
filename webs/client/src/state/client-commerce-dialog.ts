import { shallowRef } from 'vue';

export const clientCommerceRequest = shallowRef<'membership' | 'recharge'>();

// 在当前页面打开会员权益或充值弹窗。
export function showClientCommerce(mode: 'membership' | 'recharge') {
  clientCommerceRequest.value = mode;
}
