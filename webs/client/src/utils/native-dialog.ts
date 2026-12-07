/** 判断浏览器是否支持原生模态弹窗。 */
export function supportsNativeDialog() {
  return typeof HTMLDialogElement !== 'undefined' && typeof HTMLDialogElement.prototype.showModal === 'function';
}
